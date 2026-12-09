package app.atente.scanner

import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class ScannerException(message: String, cause: Throwable? = null) : CodedException(message, cause)

class AnalyzeOptions : Record {
  /** Grayscale + contrast stretch before OCR. Helps photos; harmless for screenshots. */
  @Field
  val enhance: Boolean = true
}

/**
 * On-device pipeline used by the timetable reader. Nothing leaves the phone:
 * - analyzeImage: preprocessing (orientation, scale, grayscale, contrast, dark-mode inversion),
 *   ML Kit OCR with boxes and confidence, and detection of the table's ruling lines.
 * - renderPdf: turns PDF pages into images for the same pipeline.
 * - scanDocument: Google's document scanner (edges, perspective, cleanup) via Play Services.
 */
class AtenteScannerModule : Module() {
  private var pendingScan: Promise? = null

  private val context: Context
    get() = appContext.reactContext ?: throw ScannerException("Contexto do app indisponível.")

  override fun definition() = ModuleDefinition {
    Name("AtenteScanner")

    Constant("isDocumentScannerAvailable") { true }

    AsyncFunction("analyzeImage") { uri: String, options: AnalyzeOptions ->
      analyze(Uri.parse(uri), options.enhance)
    }

    AsyncFunction("renderPdf") { uri: String, maxPages: Int ->
      renderPdf(Uri.parse(uri), maxPages)
    }

    AsyncFunction("scanDocument") { promise: Promise ->
      startScan(promise)
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode == SCAN_REQUEST_CODE) {
        val promise = pendingScan
        pendingScan = null
        if (promise != null) {
          if (payload.resultCode == Activity.RESULT_OK) {
            val result = GmsDocumentScanningResult.fromActivityResultIntent(payload.data)
            promise.resolve(result?.pages?.firstOrNull()?.imageUri?.toString())
          } else {
            promise.resolve(null)
          }
        }
      }
    }
  }

  // ---------- analyze ----------

  private fun analyze(uri: Uri, enhance: Boolean): Map<String, Any?> {
    val source = loadBitmap(uri)
    val scaled = scaleForOcr(source)
    if (scaled !== source) source.recycle()

    val width = scaled.width
    val height = scaled.height
    val pixels = IntArray(width * height)
    scaled.getPixels(pixels, 0, width, 0, 0, width, height)

    // Luminance + histogram.
    val gray = ByteArray(width * height)
    val histogram = IntArray(256)
    for (i in pixels.indices) {
      val p = pixels[i]
      val l = (((p shr 16) and 0xFF) * 299 + ((p shr 8) and 0xFF) * 587 + (p and 0xFF) * 114) / 1000
      gray[i] = l.toByte()
      histogram[l]++
    }

    // Dark-mode screenshots: the most common shade (background) is dark, so invert.
    val background = histogram.indices.maxByOrNull { histogram[it] } ?: 255
    val inverted = background < 110

    // Contrast stretch between the 1st and 99th percentiles.
    val total = pixels.size
    val low = percentile(histogram, total, 0.01, inverted)
    val high = percentile(histogram, total, 0.99, inverted)
    val range = max(1, high - low)
    val stretchedHistogram = IntArray(256)
    for (i in gray.indices) {
      var l = gray[i].toInt() and 0xFF
      if (inverted) l = 255 - l
      if (range > 10) l = ((l - low) * 255 / range).coerceIn(0, 255)
      gray[i] = l.toByte()
      stretchedHistogram[l]++
      if (enhance) pixels[i] = Color.rgb(l, l, l)
    }

    val ocrBitmap = if (enhance) {
      Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
    } else {
      scaled
    }

    val stretchedBackground = stretchedHistogram.indices.maxByOrNull { stretchedHistogram[it] } ?: 255
    val rulings = detectRulings(gray, width, height, stretchedBackground)

    val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    val text = try {
      Tasks.await(recognizer.process(InputImage.fromBitmap(ocrBitmap, 0)))
    } finally {
      recognizer.close()
      if (ocrBitmap !== scaled) ocrBitmap.recycle()
      scaled.recycle()
    }

    val blocks = text.textBlocks.map { block ->
      mapOf(
        "text" to block.text,
        "frame" to rectMap(block.boundingBox),
        "lines" to block.lines.map { line ->
          mapOf(
            "text" to line.text,
            "frame" to rectMap(line.boundingBox),
            "confidence" to line.confidence.toDouble(),
            "angle" to line.angle.toDouble(),
            "elements" to line.elements.map { element ->
              mapOf(
                "text" to element.text,
                "frame" to rectMap(element.boundingBox),
                "confidence" to element.confidence.toDouble()
              )
            }
          )
        }
      )
    }

    return mapOf(
      "width" to width,
      "height" to height,
      "inverted" to inverted,
      "blocks" to blocks,
      "rulings" to rulings
    )
  }

  private fun percentile(histogram: IntArray, total: Int, fraction: Double, inverted: Boolean): Int {
    val target = (total * fraction).toLong()
    var seen = 0L
    for (i in 0..255) {
      val level = if (inverted) 255 - i else i
      seen += histogram[level]
      if (seen >= target) return i
    }
    return 255
  }

  private fun rectMap(rect: Rect?): Map<String, Int> {
    val r = rect ?: Rect()
    return mapOf("left" to r.left, "top" to r.top, "right" to r.right, "bottom" to r.bottom)
  }

  private fun loadBitmap(uri: Uri): Bitmap {
    val resolver = context.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
      throw ScannerException("Não foi possível abrir a imagem.")
    }
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE * 2) sample *= 2
    val options = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw ScannerException("Não foi possível abrir a imagem.")

    val orientation = runCatching {
      resolver.openInputStream(uri)?.use {
        ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
      }
    }.getOrNull() ?: ExifInterface.ORIENTATION_NORMAL

    val degrees = when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    }
    if (degrees == 0f) return decoded
    val rotated = Bitmap.createBitmap(
      decoded, 0, 0, decoded.width, decoded.height, Matrix().apply { postRotate(degrees) }, true
    )
    if (rotated !== decoded) decoded.recycle()
    return rotated
  }

  /** ML Kit wants characters at least ~16 px tall: upscale small prints, cap huge photos. */
  private fun scaleForOcr(bitmap: Bitmap): Bitmap {
    val longest = max(bitmap.width, bitmap.height)
    val scale = when {
      longest < MIN_SIDE -> min(2.5f, TARGET_SIDE.toFloat() / longest)
      longest > MAX_SIDE -> MAX_SIDE.toFloat() / longest
      else -> 1f
    }
    if (scale == 1f) return bitmap
    return Bitmap.createScaledBitmap(
      bitmap,
      (bitmap.width * scale).roundToInt(),
      (bitmap.height * scale).roundToInt(),
      true
    )
  }

  // ---------- ruling lines ----------

  private class Segment(var a0: Int, var a1: Int, var b0: Int, var b1: Int, var sum: Long, var count: Int)

  /**
   * Finds the table's straight lines as long runs of "ink" pixels. A pixel is ink when it is
   * clearly darker than the page background (so light-gray header fills don't count).
   * Gaps in a line (e.g. a missing border between merged cells) split it into segments,
   * which is how the layout engine detects merged cells.
   */
  private fun detectRulings(gray: ByteArray, width: Int, height: Int, background: Int): Map<String, Any> {
    val threshold = background - INK_DELTA
    val ink = { x: Int, y: Int -> (gray[y * width + x].toInt() and 0xFF) < threshold }
    val horizontal = scanSegments(
      outer = height, inner = width,
      minLength = max(40, (width * 0.04).toInt()),
      maxThickness = max(6, height / 150),
      isInk = { y, x -> ink(x, y) }
    )
    val vertical = scanSegments(
      outer = width, inner = height,
      minLength = max(20, (height * 0.015).toInt()),
      maxThickness = max(6, width / 150),
      isInk = { x, y -> ink(x, y) }
    )
    return mapOf("horizontal" to horizontal, "vertical" to vertical)
  }

  /** Runs along `inner` for every `outer` index; stacks of overlapping runs become one segment. */
  private fun scanSegments(
    outer: Int,
    inner: Int,
    minLength: Int,
    maxThickness: Int,
    isInk: (Int, Int) -> Boolean
  ): List<Map<String, Int>> {
    val active = mutableListOf<Segment>()
    val done = mutableListOf<Segment>()
    for (o in 0 until outer) {
      var i = 0
      while (i < inner) {
        if (!isInk(o, i)) {
          i++
          continue
        }
        val start = i
        var end = i
        var gap = 0
        while (i < inner && gap <= MAX_GAP) {
          if (isInk(o, i)) {
            end = i
            gap = 0
          } else {
            gap++
          }
          i++
        }
        if (end - start + 1 >= minLength) {
          val match = active.firstOrNull { s ->
            s.a1 >= o - 2 && overlap(s.b0, s.b1, start, end) >= 0.5 * min(s.b1 - s.b0, end - start)
          }
          if (match != null) {
            match.a1 = o
            match.b0 = min(match.b0, start)
            match.b1 = max(match.b1, end)
            match.sum += o
            match.count++
          } else {
            active.add(Segment(o, o, start, end, o.toLong(), 1))
          }
        }
      }
      val finished = active.filter { it.a1 < o - 2 }
      done.addAll(finished)
      active.removeAll(finished)
    }
    done.addAll(active)
    return done
      .filter { it.a1 - it.a0 + 1 <= maxThickness }
      .sortedByDescending { it.b1 - it.b0 }
      .take(MAX_SEGMENTS)
      .map { mapOf("pos" to (it.sum / it.count).toInt(), "start" to it.b0, "end" to it.b1) }
  }

  private fun overlap(a0: Int, a1: Int, b0: Int, b1: Int) = max(0, min(a1, b1) - max(a0, b0))

  // ---------- PDF ----------

  private fun renderPdf(uri: Uri, maxPages: Int): Map<String, Any> {
    val descriptor = try {
      context.contentResolver.openFileDescriptor(uri, "r")
    } catch (e: Exception) {
      throw ScannerException("Não foi possível abrir o PDF.", e)
    } ?: throw ScannerException("Não foi possível abrir o PDF.")

    val renderer = try {
      PdfRenderer(descriptor)
    } catch (e: SecurityException) {
      descriptor.close()
      throw ScannerException("Esse PDF tem senha. Exporte uma versão sem senha.", e)
    } catch (e: Exception) {
      descriptor.close()
      throw ScannerException("Esse arquivo não parece ser um PDF válido.", e)
    }

    try {
      val pageCount = renderer.pageCount
      val stamp = System.currentTimeMillis()
      val pages = (0 until min(pageCount, max(1, maxPages))).map { index ->
        val page = renderer.openPage(index)
        try {
          val scale = (PDF_TARGET_WIDTH.toFloat() / page.width).coerceIn(1f, 4f)
          val w = (page.width * scale).roundToInt()
          val h = (page.height * scale).roundToInt()
          val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
          bitmap.eraseColor(Color.WHITE)
          page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          val file = File(context.cacheDir, "atente-pdf-$stamp-$index.jpg")
          FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it) }
          bitmap.recycle()
          mapOf("uri" to Uri.fromFile(file).toString(), "width" to w, "height" to h)
        } finally {
          page.close()
        }
      }
      return mapOf("pageCount" to pageCount, "pages" to pages)
    } finally {
      renderer.close()
      descriptor.close()
    }
  }

  // ---------- document scanner ----------

  private fun startScan(promise: Promise) {
    val activity = appContext.currentActivity
    if (activity == null) {
      promise.reject(ScannerException("Tela indisponível para abrir o scanner."))
      return
    }
    if (pendingScan != null) {
      promise.reject(ScannerException("O scanner já está aberto."))
      return
    }
    val options = GmsDocumentScannerOptions.Builder()
      .setGalleryImportAllowed(true)
      .setPageLimit(1)
      .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
      .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
      .build()
    pendingScan = promise
    GmsDocumentScanning.getClient(options)
      .getStartScanIntent(activity)
      .addOnSuccessListener { sender ->
        try {
          activity.startIntentSenderForResult(sender, SCAN_REQUEST_CODE, null, 0, 0, 0)
        } catch (e: Exception) {
          pendingScan = null
          promise.reject(ScannerException("Não foi possível abrir o scanner.", e))
        }
      }
      .addOnFailureListener { e ->
        pendingScan = null
        promise.reject(ScannerException("Scanner indisponível neste aparelho.", e))
      }
  }

  companion object {
    private const val SCAN_REQUEST_CODE = 0x5ca4
    private const val MIN_SIDE = 1600
    private const val TARGET_SIDE = 2200
    private const val MAX_SIDE = 4000
    private const val PDF_TARGET_WIDTH = 2000
    private const val INK_DELTA = 60
    private const val MAX_GAP = 2
    private const val MAX_SEGMENTS = 400
  }
}
