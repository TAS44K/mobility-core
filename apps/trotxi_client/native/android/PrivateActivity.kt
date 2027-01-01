package com.trotxi.privacy

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/** Keep observing screen-off while Flutter is stopped, including a quick unlock. */
open class PrivateActivity : FlutterFragmentActivity() {
    private var lockVersion = 0L
    private val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) lockVersion++
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
        // This filter only receives a protected system broadcast.
        registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF))
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "trotxi/session_privacy")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "lockVersion" -> {
                        val locked = getSystemService(KeyguardManager::class.java).isDeviceLocked
                        result.success(if (locked) -1L else lockVersion)
                    }
                    "inSplitScreen" -> result.success(isInMultiWindowMode)
                    else -> result.notImplemented()
                }
            }
    }

    override fun onPause() {
        // Older Android versions have no recents-only screenshot setting.
        if (Build.VERSION.SDK_INT < 33) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (Build.VERSION.SDK_INT < 33) window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    override fun onDestroy() {
        unregisterReceiver(screenOff)
        super.onDestroy()
    }
}
