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
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.itemsIndexed
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.foundation.rotary.RotaryScrollableDefaults
import androidx.wear.compose.foundation.rotary.rotaryScrollable
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.CircularProgressIndicator
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.PositionIndicator
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import androidx.wear.compose.material.TimeText
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

private val OledBlack = Color(0xFF000000)
private val Ember = Color(0xFF9d8cf6)
private val EmberCard = Color(0xFF1E1A33)
private val EmberSoft = Color(0xFFc4bafa)
private val AvatarBg = Color(0xFFE6E1FD)
private val AvatarText = Color(0xFF130d2b)
private val OnEmber = Color(0xFF130d2b)
private val CardDark = Color(0xFF16181D)
private val ProgressTrack = Color(0xFF1F2937)
private val SuccessGreen = Color(0xFF10B981)
private val DangerRose = Color(0xFFEF4444)
private val DangerSurface = Color(0xFF2A1519)
private val TextMuted = Color(0xFF9CA3AF)

private enum class ActiveSubView {
    LOGGER,
    EXERCISES,
    CONFIRM_FINISH,
    CONFIRM_DISCARD
}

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
        WearWorkoutRepository.loadCachedCatalog(applicationContext)
        hydrateLatestDataItems()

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

    private fun hydrateLatestDataItems() {
        val appContext = applicationContext
        Thread {
            var foundCatalog = WearWorkoutRepository.catalog.value != null
            try {
                val client = Wearable.getDataClient(appContext)
                val items = com.google.android.gms.tasks.Tasks.await(client.dataItems)
                items.use { buf ->
                    for (item in buf) {
                        when (item.uri.path) {
                            "/anvil/workout/state" -> {
                                val json = DataMapItem.fromDataItem(item).dataMap.getString("payload")
                                if (!json.isNullOrBlank()) {
                                    WearWorkoutRepository.parseStateJson(json)
                                }
                            }
                            "/anvil/routines/catalog" -> {
                                val json = DataMapItem.fromDataItem(item).dataMap.getString("payload")
                                if (!json.isNullOrBlank()) {
                                    WearWorkoutRepository.parseRoutinesCatalogJson(appContext, json)
                                    foundCatalog = true
                                }
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // no data items yet
            }
            if (!foundCatalog) {
                kotlinx.coroutines.runBlocking {
                    WearWorkoutRepository.requestRoutinesSync(appContext)
                }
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

private fun startHeartRateServiceIfPermitted(context: Context) {
    val hasPerm = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.BODY_SENSORS
    ) == PackageManager.PERMISSION_GRANTED
    if (hasPerm) {
        try {
            WorkoutHeartRateService.start(context)
        } catch (_: Exception) {
            // ignore if OS blocks foreground service start
        }
    }
}

private fun formatClock(totalSeconds: Long): String {
    val s = totalSeconds.coerceAtLeast(0L)
    val h = s / 3600
    val m = (s % 3600) / 60
    val r = s % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
}

private fun formatWeightCompact(kg: Double, unit: String): String {
    val value = if (unit == "lb") kg * 2.20462 else kg
    val rounded = kotlin.math.round(value * 10.0) / 10.0
    return if (rounded % 1.0 == 0.0) rounded.toInt().toString() else "%.1f".format(rounded)
}

private fun exerciseInitials(name: String): String {
    val parts = name.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
    return when {
        parts.isEmpty() -> "EX"
        parts.size == 1 -> parts[0].take(2).uppercase()
        else -> (parts[0].first().toString() + parts[1].first().toString()).uppercase()
    }
}

@Composable
private fun AnvilWearApp() {
    val workout by WearWorkoutRepository.workout.collectAsState()
    val catalog by WearWorkoutRepository.catalog.collectAsState()
    val isSyncing by WearWorkoutRepository.isSyncingCatalog.collectAsState()
    val liveBpm by WearWorkoutRepository.liveBpm.collectAsState()

    var selectedRoutine by remember { mutableStateOf<WearRoutineItem?>(null) }
    var activeSubView by remember { mutableStateOf(ActiveSubView.LOGGER) }
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }

    LaunchedEffect(Unit) {
        while (true) {
            nowMs = System.currentTimeMillis()
            delay(1000L)
        }
    }

    // Timeout safety on the sync spinner if phone is out of Bluetooth range
    LaunchedEffect(isSyncing) {
        if (isSyncing) {
            delay(12_000L)
            WearWorkoutRepository.setSyncingCatalog(false)
        }
    }

    // Reset subview whenever active workout starts or ends
    LaunchedEffect(workout == null) {
        if (workout == null) {
            activeSubView = ActiveSubView.LOGGER
        } else {
            selectedRoutine = null
        }
    }

    val currentWorkout = workout
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack)
    ) {
        if (currentWorkout == null) {
            val detailRoutine = selectedRoutine
            if (detailRoutine != null) {
                BackHandler { selectedRoutine = null }
                RoutineDetailScreen(
                    routine = detailRoutine,
                    onBack = { selectedRoutine = null }
                )
            } else {
                RoutinesHomeScreen(
                    catalog = catalog,
                    isSyncing = isSyncing,
                    onSelectRoutine = { selectedRoutine = it }
                )
            }
        } else {
            val restEndsAt = currentWorkout.restTimerEndsAt
            val appContext = LocalContext.current.applicationContext
            LaunchedEffect(restEndsAt) { RestAlert.schedule(appContext, restEndsAt) }
            if (restEndsAt != null && restEndsAt > nowMs && activeSubView == ActiveSubView.LOGGER) {
                val upEx = currentWorkout.exercises.getOrNull(currentWorkout.selectedExerciseIndex)
                RestTimerScreen(
                    nextUp = upEx?.let { "${it.name} · Set ${currentWorkout.selectedSetIndex + 1}" } ?: "",
                    endsAt = restEndsAt,
                    totalSeconds = (currentWorkout.restTimerTotalSeconds ?: 90).coerceAtLeast(1),
                    nowMs = nowMs,
                    liveBpm = liveBpm
                )
            } else {
                when (activeSubView) {
                    ActiveSubView.LOGGER -> ActiveWorkoutScreen(
                        workout = currentWorkout,
                        nowMs = nowMs,
                        liveBpm = liveBpm,
                        onOpenExercises = { activeSubView = ActiveSubView.EXERCISES }
                    )
                    ActiveSubView.EXERCISES -> {
                        BackHandler { activeSubView = ActiveSubView.LOGGER }
                        WorkoutExercisesListScreen(
                            workout = currentWorkout,
                            nowMs = nowMs,
                            onSelectExercise = { idx ->
                                WearWorkoutRepository.selectExerciseAt(idx)
                                activeSubView = ActiveSubView.LOGGER
                            },
                            onFinishClick = { activeSubView = ActiveSubView.CONFIRM_FINISH },
                            onDiscardClick = { activeSubView = ActiveSubView.CONFIRM_DISCARD }
                        )
                    }
                    ActiveSubView.CONFIRM_FINISH -> {
                        BackHandler { activeSubView = ActiveSubView.EXERCISES }
                        ConfirmWorkoutActionScreen(
                            title = "Finish Workout?",
                            workout = currentWorkout,
                            nowMs = nowMs,
                            confirmLabel = "Finish",
                            confirmColor = SuccessGreen,
                            isDiscard = false,
                            onCancel = { activeSubView = ActiveSubView.EXERCISES }
                        )
                    }
                    ActiveSubView.CONFIRM_DISCARD -> {
                        BackHandler { activeSubView = ActiveSubView.EXERCISES }
                        ConfirmWorkoutActionScreen(
                            title = "Discard Workout?",
                            workout = currentWorkout,
                            nowMs = nowMs,
                            confirmLabel = "Discard",
                            confirmColor = DangerRose,
                            isDiscard = true,
                            onCancel = { activeSubView = ActiveSubView.EXERCISES }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RoutinesHomeScreen(
    catalog: WearRoutinesCatalog?,
    isSyncing: Boolean,
    onSelectRoutine: (WearRoutineItem) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberScalingLazyListState()
    val focusRequester = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        try {
            focusRequester.requestFocus()
        } catch (_: Exception) {
            // ignore
        }
    }

    val groupedFolders = remember(catalog) {
        if (catalog == null) emptyList()
        else catalog.folders.mapNotNull { folder ->
            val items = catalog.routines.filter { it.folderId == folder.id }
            if (items.isEmpty()) null else folder.name to items
        }
    }
    val unassigned = remember(catalog) {
        if (catalog == null) emptyList()
        else {
            val validFolderIds = catalog.folders.map { it.id }.toSet()
            catalog.routines.filter { it.folderId == null || !validFolderIds.contains(it.folderId) }
        }
    }

    Scaffold(
        timeText = { TimeText() },
        positionIndicator = { PositionIndicator(scalingLazyListState = listState) }
    ) {
        ScalingLazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .rotaryScrollable(
                    behavior = RotaryScrollableDefaults.behavior(scrollableState = listState),
                    focusRequester = focusRequester
                ),
            contentPadding = PaddingValues(top = 28.dp, bottom = 32.dp, start = 10.dp, end = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Title
            item {
                Text(
                    text = "Routines",
                    color = Color.White,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center
                )
            }

            // Sync routines call-to-action
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .clip(RoundedCornerShape(24.dp))
                        .background(EmberCard)
                        .clickable(enabled = !isSyncing) {
                            vibrate(context, 40L)
                            scope.launch { WearWorkoutRepository.requestRoutinesSync(context) }
                        }
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (isSyncing) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            indicatorColor = Color.White,
                            trackColor = Color.White.copy(alpha = 0.25f),
                            strokeWidth = 2.dp
                        )
                    } else {
                        Text(
                            text = "↻",
                            color = Color.White,
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Text(
                        text = if (isSyncing) "Syncing..." else "Sync routines",
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            // Weekly workout progress with segmented bar
            item {
                val done = catalog?.weeklyWorkoutsDone ?: 0
                val goal = (catalog?.weeklyWorkoutsGoal ?: 3).coerceAtLeast(1)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp, horizontal = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = "This Week",
                        color = EmberSoft,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = "$done/$goal Workouts",
                        color = Color.White,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 2.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        repeat(goal.coerceAtMost(5)) { idx ->
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(3.dp)
                                    .clip(RoundedCornerShape(2.dp))
                                    .background(if (idx < done) Ember else ProgressTrack)
                            )
                        }
                    }
                }
            }

            // Quick Start Empty Workout button
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(42.dp)
                        .clip(RoundedCornerShape(21.dp))
                        .background(CardDark)
                        .clickable {
                            vibrate(context, 60L)
                            WearWorkoutRepository.startEmptyWorkoutOptimistically()
                            startHeartRateServiceIfPermitted(context)
                            scope.launch {
                                WearWorkoutRepository.sendStartWorkout(context, null, "Quick Workout")
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "+ Empty Workout",
                        color = Color.White,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            // Folder sections
            for ((folderName, items) in groupedFolders) {
                item {
                    Text(
                        text = "$folderName (${items.size})",
                        color = EmberSoft,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 8.dp, bottom = 2.dp, start = 6.dp, end = 6.dp)
                    )
                }
                items(items, key = { it.id }) { routine ->
                    RoutinePillCard(routine = routine, onClick = { onSelectRoutine(routine) })
                }
            }

            // Unassigned routines
            if (unassigned.isNotEmpty()) {
                item {
                    Text(
                        text = "My Routines (${unassigned.size})",
                        color = EmberSoft,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 8.dp, bottom = 2.dp)
                    )
                }
                items(unassigned, key = { it.id }) { routine ->
                    RoutinePillCard(routine = routine, onClick = { onSelectRoutine(routine) })
                }
            }

            // Empty state
            if (catalog == null || catalog.routines.isEmpty()) {
                item {
                    Text(
                        text = "Open Anvil on your phone and tap Sync routines to load your workouts.",
                        color = TextMuted,
                        fontSize = 11.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun RoutinePillCard(
    routine: WearRoutineItem,
    onClick: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(26.dp))
            .background(EmberCard)
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        Text(
            text = routine.name,
            color = Color.White,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            lineHeight = 16.sp
        )
        Text(
            text = "${routine.exercises.size} ${if (routine.exercises.size == 1) "exercise" else "exercises"}",
            color = EmberSoft,
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium
        )
    }
}

@Composable
private fun RoutineDetailScreen(
    routine: WearRoutineItem,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberScalingLazyListState()
    val focusRequester = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        try {
            focusRequester.requestFocus()
        } catch (_: Exception) {
            // ignore
        }
    }

    Scaffold(
        timeText = { TimeText() },
        positionIndicator = { PositionIndicator(scalingLazyListState = listState) }
    ) {
        ScalingLazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .rotaryScrollable(
                    behavior = RotaryScrollableDefaults.behavior(scrollableState = listState),
                    focusRequester = focusRequester
                ),
            contentPadding = PaddingValues(top = 26.dp, bottom = 30.dp, start = 10.dp, end = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Routine Title + Exercise Count
            item {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                    modifier = Modifier.padding(horizontal = 8.dp)
                ) {
                    Text(
                        text = routine.name,
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        lineHeight = 17.sp
                    )
                    Text(
                        text = "${routine.exercises.size} ${if (routine.exercises.size == 1) "exercise" else "exercises"}",
                        color = TextMuted,
                        fontSize = 11.sp
                    )
                }
            }

            // Primary "Start Workout" call-to-action
            item {
                Button(
                    onClick = {
                        vibrate(context, 75L)
                        WearWorkoutRepository.startRoutineOptimistically(routine)
                        startHeartRateServiceIfPermitted(context)
                        scope.launch {
                            WearWorkoutRepository.sendStartWorkout(context, routine.id, routine.name)
                        }
                    },
                    colors = ButtonDefaults.buttonColors(backgroundColor = Ember),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp),
                    shape = RoundedCornerShape(24.dp)
                ) {
                    Text(
                        text = "Start Workout",
                        color = OnEmber,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }

            // Exercise preview rows (circular monogram avatar + name + set count)
            itemsIndexed(routine.exercises) { _, ex ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 4.dp, vertical = 3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .background(AvatarBg),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = exerciseInitials(ex.name),
                            color = AvatarText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = ex.name,
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            lineHeight = 14.sp
                        )
                        Text(
                            text = "${ex.sets.size} ${if (ex.sets.size == 1) "set" else "sets"}",
                            color = TextMuted,
                            fontSize = 10.sp
                        )
                    }
                }
            }

            item {
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "‹ Back to routines",
                    color = TextMuted,
                    fontSize = 11.sp,
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable(onClick = onBack)
                        .padding(horizontal = 10.dp, vertical = 6.dp)
                )
            }
        }
    }
}

@Composable
private fun ActiveWorkoutScreen(
    workout: WearWorkoutState,
    nowMs: Long,
    liveBpm: Int?,
    onOpenExercises: () -> Unit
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
    val totalSets = workout.exercises.sumOf { it.sets.size }
    val doneSets = workout.exercises.sumOf { e -> e.sets.count { it.isCompleted } }
    val weightStepKg = if (workout.weightUnit == "lb") 2.26796 else 2.5

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        // Top status bar: elapsed clock + live BPM + sets count
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = formatClock(elapsedSec),
                color = Ember,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace
            )
            if (liveBpm != null) {
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "♥ $liveBpm",
                    color = DangerRose,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace
                )
            }
            if (totalSets > 0) {
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "$doneSets/$totalSets",
                    color = TextMuted,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace
                )
            }
        }

        if (ex == null) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(
                    text = workout.title,
                    color = Color.White,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = "Add exercises on your phone\nor finish when done",
                    color = TextMuted,
                    fontSize = 11.sp,
                    textAlign = TextAlign.Center
                )
            }
            Button(
                onClick = onOpenExercises,
                colors = ButtonDefaults.buttonColors(backgroundColor = CardDark),
                modifier = Modifier
                    .fillMaxWidth(0.85f)
                    .height(38.dp)
            ) {
                Text(
                    text = "Workout Options",
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        } else {
            // Tappable Exercise Title & Set Counter + Prev hint
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .clickable(onClick = onOpenExercises)
                    .padding(horizontal = 6.dp, vertical = 2.dp)
            ) {
                Text(
                    text = ex.name,
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center
                )
                val setTag = when (set?.setType) {
                    "warmup" -> " · W"
                    "failure" -> " · F"
                    "dropset" -> " · D"
                    else -> ""
                } + (if (set?.isCompleted == true) " ✓" else "")
                Text(
                    text = "Set ${workout.selectedSetIndex + 1}/${ex.sets.size.coerceAtLeast(1)}$setTag",
                    color = EmberSoft,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium
                )
                val prevW = set?.previousWeightKg
                val prevR = set?.previousReps
                if (prevW != null || prevR != null) {
                    val prevLabel = buildString {
                        append("Prev ")
                        if (prevW != null) append("${formatWeightCompact(prevW, workout.weightUnit)}${workout.weightUnit}")
                        if (prevW != null && prevR != null) append(" × ")
                        if (prevR != null) append(prevR)
                    }
                    Text(
                        text = prevLabel,
                        color = TextMuted,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }

            // Weight & Reps wheels: drag up/down (or tap the top/bottom value) to change
            if (set != null) {
                val weightNow = set.weightKg ?: 0.0
                val repsNow = set.reps ?: 0
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    WheelPicker(
                        above = if (weightNow - weightStepKg >= 0.0) "${formatWeightCompact(weightNow - weightStepKg, workout.weightUnit)} ${workout.weightUnit}" else "",
                        current = "${formatWeightCompact(weightNow, workout.weightUnit)} ${workout.weightUnit}",
                        below = "${formatWeightCompact(weightNow + weightStepKg, workout.weightUnit)} ${workout.weightUnit}",
                        onDecrease = { WearWorkoutRepository.adjustCurrentSet(-weightStepKg, 0) },
                        onIncrease = { WearWorkoutRepository.adjustCurrentSet(weightStepKg, 0) },
                        modifier = Modifier.width(98.dp)
                    )
                    WheelPicker(
                        above = if (repsNow > 0) "×${repsNow - 1}" else "",
                        current = "×$repsNow",
                        below = "×${repsNow + 1}",
                        onDecrease = { WearWorkoutRepository.adjustCurrentSet(0.0, -1) },
                        onIncrease = { WearWorkoutRepository.adjustCurrentSet(0.0, 1) },
                        modifier = Modifier.width(72.dp)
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
                colors = ButtonDefaults.buttonColors(backgroundColor = Ember),
                modifier = Modifier
                    .fillMaxWidth(0.92f)
                    .height(40.dp),
                shape = RoundedCornerShape(20.dp)
            ) {
                Text(
                    text = "✓ Complete Set",
                    color = OnEmber,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        // Bottom bar: Prev ‹ · Exercises pill · Next ›
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "‹",
                color = Color.White,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable { WearWorkoutRepository.stepSet(-1) }
                    .padding(horizontal = 8.dp, vertical = 2.dp)
            )
            Text(
                text = if (workout.exercises.isNotEmpty()) {
                    "Exercises ${workout.selectedExerciseIndex + 1}/${workout.exercises.size}"
                } else {
                    "Finish / Options"
                },
                color = Color.White,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(CardDark)
                    .clickable(onClick = onOpenExercises)
                    .padding(horizontal = 10.dp, vertical = 4.dp)
            )
            Text(
                text = "›",
                color = Color.White,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable { WearWorkoutRepository.stepSet(1) }
                    .padding(horizontal = 8.dp, vertical = 2.dp)
            )
        }
    }
}

@Composable
private fun WorkoutExercisesListScreen(
    workout: WearWorkoutState,
    nowMs: Long,
    onSelectExercise: (Int) -> Unit,
    onFinishClick: () -> Unit,
    onDiscardClick: () -> Unit
) {
    val listState = rememberScalingLazyListState()
    val focusRequester = remember { FocusRequester() }
    val startMs = remember(workout.startTime) {
        try {
            Instant.parse(workout.startTime).toEpochMilli()
        } catch (_: Exception) {
            nowMs
        }
    }
    val elapsedSec = ((nowMs - startMs) / 1000L).coerceAtLeast(0L)
    val totalSets = workout.exercises.sumOf { it.sets.size }
    val doneSets = workout.exercises.sumOf { e -> e.sets.count { it.isCompleted } }

    LaunchedEffect(Unit) {
        try {
            focusRequester.requestFocus()
        } catch (_: Exception) {
            // ignore
        }
    }

    Scaffold(
        timeText = { TimeText() },
        positionIndicator = { PositionIndicator(scalingLazyListState = listState) }
    ) {
        ScalingLazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .rotaryScrollable(
                    behavior = RotaryScrollableDefaults.behavior(scrollableState = listState),
                    focusRequester = focusRequester
                ),
            contentPadding = PaddingValues(top = 26.dp, bottom = 32.dp, start = 10.dp, end = 10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            item {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = workout.title,
                        color = Color.White,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        text = "$doneSets/$totalSets sets · ${formatClock(elapsedSec)}",
                        color = EmberSoft,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }

            itemsIndexed(workout.exercises) { idx, ex ->
                val exDone = ex.sets.count { it.isCompleted }
                val exTotal = ex.sets.size
                val allDone = exTotal > 0 && exDone == exTotal
                val isSelected = idx == workout.selectedExerciseIndex
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(if (isSelected) EmberCard else CardDark)
                        .then(
                            if (isSelected) {
                                Modifier.border(1.dp, Ember, RoundedCornerShape(18.dp))
                            } else {
                                Modifier
                            }
                        )
                        .clickable { onSelectExercise(idx) }
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(18.dp)
                            .clip(CircleShape)
                            .background(if (allDone) SuccessGreen else Color(0xFF2C2F36)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (allDone) "✓" else "${idx + 1}",
                            color = if (allDone) Color(0xFF041A12) else Color.White,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = ex.name,
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = "$exDone/$exTotal sets",
                            color = if (allDone) SuccessGreen else TextMuted,
                            fontSize = 10.sp
                        )
                    }
                }
            }

            item {
                Spacer(modifier = Modifier.height(6.dp))
                Button(
                    onClick = onFinishClick,
                    colors = ButtonDefaults.buttonColors(backgroundColor = SuccessGreen),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(44.dp),
                    shape = RoundedCornerShape(22.dp)
                ) {
                    Text(
                        text = "Finish Workout",
                        color = Color(0xFF041A12),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }

            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(38.dp)
                        .clip(RoundedCornerShape(19.dp))
                        .background(DangerSurface)
                        .clickable(onClick = onDiscardClick),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "Discard Workout",
                        color = DangerRose,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }
    }
}

@Composable
private fun ConfirmWorkoutActionScreen(
    title: String,
    workout: WearWorkoutState,
    nowMs: Long,
    confirmLabel: String,
    confirmColor: Color,
    isDiscard: Boolean,
    onCancel: () -> Unit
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
    val doneSets = workout.exercises.sumOf { e -> e.sets.count { it.isCompleted } }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = title,
            color = Color.White,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = "$doneSets sets · ${formatClock(elapsedSec)}",
            color = EmberSoft,
            fontSize = 12.sp,
            fontFamily = FontFamily.Monospace
        )
        Spacer(modifier = Modifier.height(14.dp))
        Button(
            onClick = {
                val id = workout.workoutId
                vibrate(context, 100L)
                try {
                    WorkoutHeartRateService.stop(context)
                } catch (_: Exception) {
                    // ignore
                }
                WearWorkoutRepository.clearWorkout()
                scope.launch {
                    if (isDiscard) {
                        WearWorkoutRepository.sendDiscardWorkout(context, id)
                    } else {
                        WearWorkoutRepository.sendFinishWorkout(context, id)
                    }
                }
            },
            colors = ButtonDefaults.buttonColors(backgroundColor = confirmColor),
            modifier = Modifier
                .fillMaxWidth()
                .height(42.dp),
            shape = RoundedCornerShape(21.dp)
        ) {
            Text(
                text = confirmLabel,
                color = if (isDiscard) Color.White else Color(0xFF041A12),
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold
            )
        }
        Spacer(modifier = Modifier.height(8.dp))
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(36.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(CardDark)
                .clickable(onClick = onCancel),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = "Cancel",
                color = Color.White,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium
            )
        }
    }
}

@Composable
private fun WheelPicker(
    above: String,
    current: String,
    below: String,
    onDecrease: () -> Unit,
    onIncrease: () -> Unit,
    modifier: Modifier = Modifier
) {
    var dragAcc by remember { mutableStateOf(0f) }
    val stepPx = 38f
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(CardDark)
            .pointerInput(Unit) {
                detectVerticalDragGestures(
                    onDragEnd = { dragAcc = 0f },
                    onDragCancel = { dragAcc = 0f }
                ) { change, dragAmount ->
                    change.consume()
                    dragAcc += dragAmount
                    while (dragAcc <= -stepPx) {
                        onIncrease()
                        dragAcc += stepPx
                    }
                    while (dragAcc >= stepPx) {
                        onDecrease()
                        dragAcc -= stepPx
                    }
                }
            }
            .padding(vertical = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = above.ifEmpty { " " },
            color = TextMuted,
            fontSize = 12.sp,
            maxLines = 1,
            modifier = Modifier
                .clickable(onClick = onDecrease)
                .padding(vertical = 2.dp)
        )
        Text(
            text = current,
            color = Color.White,
            fontSize = 21.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            modifier = Modifier
                .padding(vertical = 1.dp)
                .border(2.dp, Ember, RoundedCornerShape(10.dp))
                .padding(horizontal = 8.dp, vertical = 3.dp)
        )
        Text(
            text = below,
            color = TextMuted,
            fontSize = 12.sp,
            maxLines = 1,
            modifier = Modifier
                .clickable(onClick = onIncrease)
                .padding(vertical = 2.dp)
        )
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
            color = Ember,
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
            color = Ember,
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
    nextUp: String,
    endsAt: Long,
    totalSeconds: Int,
    nowMs: Long,
    liveBpm: Int?
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val remainingSec = ((endsAt - nowMs + 999L) / 1000L).coerceAtLeast(0L)
    val progress = (remainingSec.toFloat() / totalSeconds.toFloat()).coerceIn(0f, 1f)

    Box(modifier = Modifier.fillMaxSize().padding(5.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(
            progress = progress,
            modifier = Modifier.fillMaxSize(),
            startAngle = 270f,
            endAngle = 270f,
            indicatorColor = Ember,
            trackColor = ProgressTrack,
            strokeWidth = 7.dp
        )

        Column(
            modifier = Modifier.padding(horizontal = 26.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = if (liveBpm != null) "REST  ·  ♥ $liveBpm" else "REST",
                color = TextMuted,
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1
            )
            Text(
                text = formatClock(remainingSec),
                color = Color.White,
                fontSize = 40.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                maxLines = 1
            )
            if (nextUp.isNotBlank()) {
                Text(
                    text = nextUp,
                    color = EmberSoft,
                    fontSize = 10.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center
                )
            }
            Spacer(modifier = Modifier.height(8.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                RestChip("−15") {
                    WearWorkoutRepository.adjustRestLocal(-15)
                    scope.launch { WearWorkoutRepository.sendRestAction(context, "sub15") }
                }
                Text(
                    text = "Skip",
                    color = OnEmber,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .background(Ember)
                        .clickable {
                            WearWorkoutRepository.skipRestLocal()
                            scope.launch { WearWorkoutRepository.sendRestAction(context, "skip") }
                        }
                        .padding(horizontal = 16.dp, vertical = 7.dp)
                )
                RestChip("+15") {
                    WearWorkoutRepository.adjustRestLocal(15)
                    scope.launch { WearWorkoutRepository.sendRestAction(context, "add15") }
                }
            }
        }
    }
}

@Composable
private fun RestChip(label: String, onClick: () -> Unit) {
    Text(
        text = label,
        color = Color.White,
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier
            .clip(RoundedCornerShape(16.dp))
            .background(CardDark)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 7.dp)
    )
}
