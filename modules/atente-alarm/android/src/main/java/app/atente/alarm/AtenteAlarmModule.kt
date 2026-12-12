package app.atente.alarm

import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.AlarmClock
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class AlarmException(message: String, cause: Throwable? = null) : CodedException(message, cause)

class AlarmOptions : Record {
  @Field
  val hour: Int = 0

  @Field
  val minute: Int = 0

  /** Label shown by the Clock app. */
  @Field
  val message: String = ""

  /** java.util.Calendar days (1 = Sunday … 7 = Saturday). Empty = rings once. */
  @Field
  val days: List<Int> = emptyList()

  /** Create it without opening the Clock app (some clock apps open anyway). */
  @Field
  val skipUi: Boolean = true
}

/** Alarms in the phone's own Clock app (AlarmClock.ACTION_SET_ALARM). */
class AtenteAlarmModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AtenteAlarm")

    Function("setAlarm") { options: AlarmOptions ->
      val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
        putExtra(AlarmClock.EXTRA_HOUR, options.hour)
        putExtra(AlarmClock.EXTRA_MINUTES, options.minute)
        if (options.message.isNotBlank()) putExtra(AlarmClock.EXTRA_MESSAGE, options.message)
        // The Clock app reads this as ArrayList<Integer>: built here, so the types are right.
        if (options.days.isNotEmpty()) putExtra(AlarmClock.EXTRA_DAYS, ArrayList(options.days))
        putExtra(AlarmClock.EXTRA_VIBRATE, true)
        putExtra(AlarmClock.EXTRA_SKIP_UI, options.skipUi)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      val context = appContext.currentActivity ?: appContext.reactContext
        ?: throw AlarmException("App indisponível para criar o despertador.")
      try {
        context.startActivity(intent)
      } catch (e: ActivityNotFoundException) {
        throw AlarmException("Nenhum app de relógio aceitou criar o despertador.", e)
      }
    }

    // Opens the Clock app's alarm list: Android lets apps create alarms, not delete or change them.
    Function("showAlarms") {
      val intent = Intent(AlarmClock.ACTION_SHOW_ALARMS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val context = appContext.currentActivity ?: appContext.reactContext
        ?: throw AlarmException("App indisponível para abrir o Relógio.")
      try {
        context.startActivity(intent)
      } catch (e: ActivityNotFoundException) {
        throw AlarmException("Não encontrei o app de relógio.", e)
      }
    }
  }
}
