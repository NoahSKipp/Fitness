package com.anvil.wear

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.CircularProgressIndicator
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

private val OledBlack = Color(0xFF000000)
private val CardDark = Color(0xFF141923)
private val AccentBlue = Color(0xFF1780EA)
private val HeartRose = Color(0xFFF43F5E)
private val TextMuted = Color(0xFF9CA3AF)

class WearMainActivity : ComponentActivity() {
    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        if (results[Manifest.permission.BODY_SENSORS] == true && WearWorkoutRepository.workout.value != null) {
            try {
                WorkoutHeartRateService.start(this)
            } catch (_: Exception) {
                // ignore
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestRequiredPermissions()
        hydrateLatestDataItem()

        setContent {
            MaterialTheme {
                AnvilWearApp()
            }
        }
    }

    private fun requestRequiredPermissions() {
        val perms = mutableListOf(Manifest.permission.BODY_SENSORS)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = perms.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            permissionLauncher.launch(missing.toTypedArray())
        }
    }

    private fun hydrateLatestDataItem() {
        val appContext = applicationContext
        Thread {
            try {
                val client = Wearable.getDataClient(appContext)
                val task = client.dataItems
                val items = com.google.android.gms.tasks.Tasks.await(task)
                items.use { buf ->
                    for (item in buf) {
                        if (item.uri.path == "/anvil/workout/state") {
                            val json = DataMapItem.fromDataItem(item).dataMap.getString("payload")
                            if (!json.isNullOrBlank()) {
                                WearWorkoutRepository.parseStateJson(json)
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // no active workout data yet
            }
        }.start()
    }
}

private fun vibrate(context: Context, durationMs: Long = 55L) {
    try {
        val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val mgr = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
            mgr.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
        vibrator.vibrate(VibrationEffect.createOneShot(durationMs, VibrationEffect.DEFAULT_AMPLITUDE))
    } catch (_: Exception) {
        // ignore
    }
}

private fun formatClock(totalSeconds: Long): String {
    val s = totalSeconds.coerceAtLeast(0L)
    val h = s / 3600
    val m = (s % 3600) / 60
    val r = s % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
}

@Composable
private fun AnvilWearApp() {
    val workout by WearWorkoutRepository.workout.collectAsState()
    val liveBpm by WearWorkoutRepository.liveBpm.collectAsState()
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }

    LaunchedEffect(Unit) {
        while (true) {
            nowMs = System.currentTimeMillis()
            delay(1000L)
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center
    ) {
        val currentWorkout = workout
        if (currentWorkout == null) {
            IdleScreen(liveBpm = liveBpm)
        } else {
            val restEndsAt = currentWorkout.restTimerEndsAt
            if (restEndsAt != null && restEndsAt > nowMs) {
                RestTimerScreen(
                    endsAt = restEndsAt,
                    totalSeconds = (currentWorkout.restTimerTotalSeconds ?: 90).coerceAtLeast(1),
                    nowMs = nowMs,
                    liveBpm = liveBpm
                )
            } else {
                ActiveWorkoutScreen(
                    workout = currentWorkout,
                    nowMs = nowMs,
                    liveBpm = liveBpm
                )
            }
        }
    }
}

@Composable
private fun IdleScreen(liveBpm: Int?) {
    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Image(
            painter = painterResource(id = R.drawable.ic_anvil_wear),
            contentDescription = "Anvil",
            modifier = Modifier.size(44.dp)
        )
        Spacer(modifier = Modifier.height(8.dp))
        Text(
            text = "Anvil",
            color = Color.White,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = "Start a workout\non your phone",
            color = TextMuted,
            fontSize = 12.sp,
            textAlign = TextAlign.Center
        )
        if (liveBpm != null) {
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "♥ $liveBpm BPM",
                color = HeartRose,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                fontFamily = FontFamily.Monospace
            )
        }
    }
}

@Composable
private fun ActiveWorkoutScreen(
    workout: WearWorkoutState,
    nowMs: Long,
    liveBpm: Int?
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val startMs = remember(workout.startTime) {
        try {
            Instant.parse(workout.startTime).toEpochMilli()
        } catch (_: Exception) {
            nowMs
        }
    }
    val elapsedSec = ((nowMs - startMs) / 1000L).coerceAtLeast(0L)
    val ex = workout.exercises.getOrNull(workout.selectedExerciseIndex)
    val set = ex?.sets?.getOrNull(workout.selectedSetIndex)

    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        // Top status bar: Elapsed timer + live HR
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = formatClock(elapsedSec),
                color = AccentBlue,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace
            )
            if (liveBpm != null) {
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "♥ $liveBpm",
                    color = HeartRose,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace
                )
            }
        }

        if (ex == null) {
            Text(
                text = workout.title,
                color = Color.White,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(8.dp))
        } else {
            // Exercise Title & Set Counter
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    text = ex.name,
                    color = Color.White,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center
                )
                Text(
                    text = "Set ${workout.selectedSetIndex + 1} / ${ex.sets.size.coerceAtLeast(1)}",
                    color = TextMuted,
                    fontSize = 11.sp
                )
            }

            // Weight & Reps Stepper Pills
            if (set != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    StepperPill(
                        label = "${formatWeightCompact(set.weightKg ?: 0.0)}kg",
                        onMinus = { WearWorkoutRepository.adjustCurrentSet(-2.5, 0) },
                        onPlus = { WearWorkoutRepository.adjustCurrentSet(2.5, 0) }
                    )
                    StepperPill(
                        label = "${set.reps ?: 0}r",
                        onMinus = { WearWorkoutRepository.adjustCurrentSet(0.0, -1) },
                        onPlus = { WearWorkoutRepository.adjustCurrentSet(0.0, 1) }
                    )
                }
            }

            // Complete Set CTA
            Button(
                onClick = {
                    val currentSet = set
                    val completed = WearWorkoutRepository.markCurrentSetCompletedLocal()
                    vibrate(context, 70L)
                    if (completed != null) {
                        scope.launch {
                            WearWorkoutRepository.sendSetCompleted(
                                context = context,
                                workoutId = workout.workoutId,
                                exerciseIndex = completed.first,
                                setIndex = completed.second,
                                weightKg = currentSet?.weightKg,
                                reps = currentSet?.reps
                            )
                        }
                    }
                },
                colors = ButtonDefaults.buttonColors(backgroundColor = AccentBlue),
                modifier = Modifier
                    .fillMaxWidth(0.9f)
                    .height(38.dp)
            ) {
                Text(
                    text = "✓ Complete Set",
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        // Bottom Prev / Next Exercise Navigation
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "‹ Prev",
                color = if (workout.selectedExerciseIndex > 0) Color.White else Color(0xFF4B5563),
                fontSize = 11.sp,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable(enabled = workout.selectedExerciseIndex > 0) {
                        WearWorkoutRepository.selectExercise(-1)
                    }
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            )
            Text(
                text = "Next ›",
                color = if (workout.selectedExerciseIndex < workout.exercises.lastIndex) Color.White else Color(0xFF4B5563),
                fontSize = 11.sp,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable(enabled = workout.selectedExerciseIndex < workout.exercises.lastIndex) {
                        WearWorkoutRepository.selectExercise(1)
                    }
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            )
        }
    }
}

@Composable
private fun StepperPill(
    label: String,
    onMinus: () -> Unit,
    onPlus: () -> Unit
) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(14.dp))
            .background(CardDark)
            .padding(horizontal = 4.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = "−",
            color = AccentBlue,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier
                .clip(CircleShape)
                .clickable(onClick = onMinus)
                .padding(horizontal = 5.dp, vertical = 2.dp)
        )
        Text(
            text = label,
            color = Color.White,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace
        )
        Text(
            text = "+",
            color = AccentBlue,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier
                .clip(CircleShape)
                .clickable(onClick = onPlus)
                .padding(horizontal = 5.dp, vertical = 2.dp)
        )
    }
}

@Composable
private fun RestTimerScreen(
    endsAt: Long,
    totalSeconds: Int,
    nowMs: Long,
    liveBpm: Int?
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val remainingSec = ((endsAt - nowMs + 999L) / 1000L).coerceAtLeast(0L)
    val progress = (remainingSec.toFloat() / totalSeconds.toFloat()).coerceIn(0f, 1f)

    LaunchedEffect(remainingSec) {
        if (remainingSec == 0L) {
            vibrate(context, 180L)
        }
    }

    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(
            progress = progress,
            modifier = Modifier.fillMaxSize().padding(4.dp),
            startAngle = 270f,
            endAngle = 270f,
            indicatorColor = AccentBlue,
            trackColor = CardDark,
            strokeWidth = 6.dp
        )

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            if (liveBpm != null) {
                Text(
                    text = "♥ $liveBpm",
                    color = HeartRose,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace
                )
            }
            Text(
                text = "REST",
                color = TextMuted,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                text = formatClock(remainingSec),
                color = Color.White,
                fontSize = 30.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace
            )
            Spacer(modifier = Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                RestChip("-15") {
                    WearWorkoutRepository.adjustRestLocal(-15)
                    scope.launch { WearWorkoutRepository.sendRestAction(context, "sub15") }
                }
                RestChip("+15") {
                    WearWorkoutRepository.adjustRestLocal(15)
                    scope.launch { WearWorkoutRepository.sendRestAction(context, "add15") }
                }
            }
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Skip",
                color = AccentBlue,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(CardDark)
                    .clickable {
                        WearWorkoutRepository.skipRestLocal()
                        scope.launch { WearWorkoutRepository.sendRestAction(context, "skip") }
                    }
                    .padding(horizontal = 14.dp, vertical = 4.dp)
            )
        }
    }
}

@Composable
private fun RestChip(label: String, onClick: () -> Unit) {
    Text(
        text = label,
        color = Color.White,
        fontSize = 11.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(CardDark)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 4.dp)
    )
}

private fun formatWeightCompact(kg: Double): String {
    return if (kg % 1.0 == 0.0) kg.toInt().toString() else "%.1f".format(kg)
}
