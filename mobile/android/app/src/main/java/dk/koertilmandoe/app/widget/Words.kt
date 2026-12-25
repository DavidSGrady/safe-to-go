package dk.koertilmandoe.app.widget

import android.content.Context
import dk.koertilmandoe.app.R
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.abs

/** Times are Mandø's, whatever zone the phone is in. */
class Words(private val context: Context) {
    private val danish = context.getString(R.string.lang) == "da"
    private val locale = Locale.forLanguageTag(if (danish) "da" else "en-GB")

    fun say(id: Int, vararg parts: Any): String = context.getString(id, *parts)
    fun time(t: Long): String = format(t, if (danish) "HH.mm" else "HH:mm")

    /** "i morgen", "torsdag"; null for today. */
    fun day(t: Long, now: Long): String? = when (date(t).toEpochDay() - date(now).toEpochDay()) {
        0L -> null
        1L -> say(R.string.tomorrow)
        else -> format(t, "EEEE")
    }

    /** "I dag", "Torsdag", at the start of a row. */
    fun weekday(t: Long, now: Long): String =
        if (date(t) == date(now)) say(R.string.today) else format(t, "EEEE").replaceFirstChar { it.uppercase(locale) }

    /** "ons", "Wed"; null for today. */
    fun shortDay(t: Long, now: Long): String? = if (date(t) == date(now)) null else format(t, "EEE").replace(".", "")

    fun signed(cm: Int): String = if (cm > 0) "+$cm" else if (cm < 0) "\u2212${abs(cm)}" else "0"

    private fun format(t: Long, pattern: String) = DateTimeFormatter.ofPattern(pattern, locale).withZone(ZONE).format(Instant.ofEpochMilli(t))

    companion object {
        val ZONE: ZoneId = ZoneId.of("Europe/Copenhagen")
        fun date(t: Long): LocalDate = Instant.ofEpochMilli(t).atZone(ZONE).toLocalDate()
    }
}

enum class Tone { GO, NO, CHECK, QUIET }

/** The one thing a widget says, in the words of the website. */
class Answer(
    val tone: Tone,
    /** Short verdict, "Kan køres nu". */
    val badge: String,
    /** "Kør senest", or the whole message when there is no time to give. */
    val lead: String,
    val time: String? = null,
)

/** What a widget shows at one moment. */
class Entry(val now: Long, val feed: Feed?, val words: Words, levelFirst: Boolean = false) {
    private val step = feed?.step(now)
    val known = step != null
    val night = feed?.isNight(now) ?: false

    val answer: Answer = run {
        fun lead(text: Int, t: Long) = listOfNotNull(words.say(text), words.day(t, now)).joinToString(" ")
        when (step?.state) {
            null -> Answer(Tone.QUIET, words.say(R.string.old), words.say(R.string.tap))
            Feed.State.GO ->
                if (step.time == null) Answer(Tone.GO, words.say(R.string.go), words.say(R.string.no_last))
                else Answer(Tone.GO, words.say(R.string.go), lead(R.string.leave_by, step.time), words.time(step.time))
            Feed.State.DUE -> Answer(Tone.CHECK, words.say(R.string.check), words.say(R.string.opening))
            Feed.State.WAIT ->
                if (step.time == null) Answer(Tone.NO, words.say(R.string.no), words.say(R.string.no_times_now))
                else Answer(Tone.NO, words.say(R.string.no), lead(R.string.wait_until, step.time), words.time(step.time))
            Feed.State.NONE -> Answer(Tone.NO, words.say(R.string.no), words.say(R.string.no_times))
            Feed.State.UNKNOWN -> Answer(Tone.QUIET, words.say(R.string.missing), words.say(R.string.tap))
        }
    }

    /** The water as the largest thing, for those who judge for themselves. Never when the numbers are too old. */
    class Level(val cm: String, val at: String, val rising: Boolean?, val answer: String)

    val first: Level? = feed?.measured?.takeIf { levelFirst && step != null && step.state != Feed.State.UNKNOWN }?.let {
        // Within half a day the hour alone can't be misread.
        fun short(text: Int, t: Long) =
            listOfNotNull(words.say(text), if (t - now < 43_200_000) null else words.shortDay(t, now), words.time(t)).joinToString(" ")
        val time = step?.time
        val said = when {
            time != null && step.state == Feed.State.GO -> short(R.string.leave_by, time)
            time != null && step.state == Feed.State.WAIT -> short(R.string.wait_until, time)
            else -> answer.badge
        }
        Level(words.signed(it.cm), words.say(R.string.measured, words.time(it.t)), feed.rising, said)
    }

    /** The measured water, so people can judge for themselves. */
    val level = feed?.measured?.let { words.say(R.string.level, words.signed(it.cm), words.time(it.t)) }
    val limit = feed?.measured?.let { words.say(R.string.limit, words.signed(feed.limit)) }
    val limitCm = feed?.measured?.let { words.say(R.string.limit_cm, words.signed(feed.limit)) }

    private val begunCounts = step?.state == Feed.State.GO || step?.state == Feed.State.DUE

    /** From now on. One that has begun counts only when the answer is "go"; until it is measured it isn't sure. */
    class Opening(val from: Long, val to: Long, val sure: Boolean)

    val openings: List<Opening> = if (step == null) emptyList() else feed!!.windows.mapNotNull { w ->
        val begun = w.start <= now
        // Without a last departure the forecast ends in the opening: green as far as the ring goes.
        val to = w.deadline ?: Long.MAX_VALUE
        if (to <= now || begun && !begunCounts) null
        else Opening(maxOf(w.start, now), to, !begun || step.state == Feed.State.GO)
    }

    /** The same as rows: "Onsdag 04.00 10.41". */
    class Trip(val day: String, val from: String, val latest: String)

    val trips: List<Trip> = if (step == null) emptyList() else feed!!.windows
        .filter { (it.deadline ?: Long.MAX_VALUE) > now && (it.start > now || begunCounts) }
        .take(3)
        .map { w ->
            val begun = w.start <= now
            Trip(
                if (begun) words.say(R.string.today) else words.weekday(w.start, now),
                if (begun && step.state == Feed.State.GO) words.say(R.string.now) else words.time(w.start),
                w.deadline?.let(words::time) ?: "\u2013",
            )
        }

    /** "Derefter ons 04.00–10.41", or the whole of the opening being waited for. */
    val next: String? = if (step == null) null else feed!!.windows.firstOrNull { it.start > now }?.let { w ->
        val hours = w.deadline?.let { "${words.time(w.start)}\u2013${words.time(it)}" } ?: words.say(R.string.from_time, words.time(w.start))
        val text = listOfNotNull(words.shortDay(w.start, now), hours).joinToString(" ")
        words.say(if (step.state == Feed.State.WAIT) R.string.drive else R.string.then, text)
    }

    /** Everything the picture says, for a screen reader. */
    val spoken: String get() {
        val first = listOfNotNull(answer.lead, answer.time).joinToString(" ")
        val said = if (this.first != null) listOf(level, limitCm, answer.badge, first) else listOf(answer.badge, first, level, limitCm)
        return said.filterNotNull().joinToString(". ")
    }
}
