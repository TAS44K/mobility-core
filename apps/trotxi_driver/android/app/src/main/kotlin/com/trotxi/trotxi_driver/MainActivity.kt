package com.trotxi.trotxi_driver

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import io.flutter.FlutterInjector
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterFragmentActivity() {
    private var sounds: SoundPool? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Media volume, so a phone left on silent still answers the driver.
        val pool = SoundPool.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            .build()
        sounds = pool
        val loader = FlutterInjector.instance().flutterLoader()
        val ids = listOf("accepted", "refused").associateWith { name ->
            runCatching {
                assets.openFd(loader.getLookupKeyForAsset("assets/sounds/$name.wav"))
                    .use { pool.load(it, 1) }
            }.getOrNull()
        }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "trotxi/scan_feedback")
            .setMethodCallHandler { call, result ->
                if (call.method !in ids) {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                ids[call.method]?.let { pool.play(it, 1f, 1f, 1, 0, 1f) }
                vibrate(call.method == "accepted")
                result.success(null)
            }
    }

    private fun vibrate(accepted: Boolean) {
        val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getSystemService(VibratorManager::class.java).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
        // Wait, buzz, wait, buzz. One short buzz to board, two long ones to stop.
        val pattern = if (accepted) longArrayOf(0, 120) else longArrayOf(0, 300, 150, 300)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(pattern, -1)
        }
    }

    override fun onDestroy() {
        sounds?.release()
        sounds = null
        super.onDestroy()
    }
}
