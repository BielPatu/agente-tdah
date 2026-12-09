import ExpoModulesCore
import PDFKit
import UIKit
import Vision

struct AnalyzeOptions: Record {
  @Field var enhance: Bool = true
}

/// iOS side of the on-device timetable reader: Apple Vision OCR (with boxes and confidence)
/// and PDF rendering with PDFKit. Ruling-line detection and the document scanner are
/// Android-only for now; the JS layout engine works from text positions without them.
public class AtenteScannerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AtenteScanner")

    Constant("isDocumentScannerAvailable") { false }

    AsyncFunction("analyzeImage") { (uri: String, _: AnalyzeOptions) throws -> [String: Any] in
      guard let url = URL(string: uri), let loaded = UIImage(contentsOfFile: url.path) else {
        throw ScannerError("Não foi possível abrir a imagem.")
      }
      let image = Self.normalized(loaded)
      guard let cgImage = image.cgImage else {
        throw ScannerError("Não foi possível abrir a imagem.")
      }
      let width = CGFloat(cgImage.width)
      let height = CGFloat(cgImage.height)

      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.recognitionLanguages = ["pt-BR", "en-US"]
      // Abbreviations like "PROJ PRÁT" are not dictionary words; don't "fix" them.
      request.usesLanguageCorrection = false
      try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])

      let observations = request.results ?? []
      let blocks: [[String: Any]] = observations.compactMap { observation in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let frame = Self.frame(observation.boundingBox, width: width, height: height)
        var elements: [[String: Any]] = []
        candidate.string.enumerateSubstrings(
          in: candidate.string.startIndex..<candidate.string.endIndex, options: .byWords
        ) { word, range, _, _ in
          guard let word = word, let box = try? candidate.boundingBox(for: range) else { return }
          elements.append([
            "text": word,
            "frame": Self.frame(box.boundingBox, width: width, height: height),
            "confidence": Double(candidate.confidence),
          ])
        }
        let line: [String: Any] = [
          "text": candidate.string,
          "frame": frame,
          "confidence": Double(candidate.confidence),
          "angle": 0.0,
          "elements": elements,
        ]
        return ["text": candidate.string, "frame": frame, "lines": [line]]
      }

      return [
        "width": Int(width),
        "height": Int(height),
        "inverted": false,
        "blocks": blocks,
        "rulings": ["horizontal": [Any](), "vertical": [Any]()],
      ]
    }

    AsyncFunction("renderPdf") { (uri: String, maxPages: Int) throws -> [String: Any] in
      guard let url = URL(string: uri), let document = PDFDocument(url: url) else {
        throw ScannerError("Não foi possível abrir o PDF.")
      }
      if document.isLocked {
        throw ScannerError("Esse PDF tem senha. Exporte uma versão sem senha.")
      }
      let count = min(document.pageCount, max(1, maxPages))
      let stamp = Int(Date().timeIntervalSince1970 * 1000)
      var pages: [[String: Any]] = []
      for index in 0..<count {
        guard let page = document.page(at: index) else { continue }
        let bounds = page.bounds(for: .mediaBox)
        let scale = min(4, max(1, 2000 / max(bounds.width, 1)))
        let size = CGSize(width: bounds.width * scale, height: bounds.height * scale)
        let image = page.thumbnail(of: size, for: .mediaBox)
        guard let data = image.jpegData(compressionQuality: 0.95) else { continue }
        let file = FileManager.default.temporaryDirectory
          .appendingPathComponent("atente-pdf-\(stamp)-\(index).jpg")
        try data.write(to: file)
        pages.append([
          "uri": file.absoluteString,
          "width": Int(image.size.width * image.scale),
          "height": Int(image.size.height * image.scale),
        ])
      }
      return ["pageCount": document.pageCount, "pages": pages]
    }

    AsyncFunction("scanDocument") { () throws -> String? in
      throw ScannerError("Scanner de documentos indisponível no iOS. Use a câmera.")
    }
  }

  /// Vision boxes are normalized with the origin at the bottom-left; JS expects pixels from top-left.
  private static func frame(_ box: CGRect, width: CGFloat, height: CGFloat) -> [String: Int] {
    return [
      "left": Int(box.minX * width),
      "top": Int((1 - box.maxY) * height),
      "right": Int(box.maxX * width),
      "bottom": Int((1 - box.minY) * height),
    ]
  }

  /// Bakes the EXIF orientation into the pixels so boxes match what the user sees.
  private static func normalized(_ image: UIImage) -> UIImage {
    if image.imageOrientation == .up { return image }
    let format = UIGraphicsImageRendererFormat.default()
    format.scale = 1
    return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: image.size))
    }
  }
}

private func ScannerError(_ message: String) -> Exception {
  return Exception(name: "ScannerError", description: message)
}
