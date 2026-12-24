package com.anvil.app

import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class PermissionsRationaleActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = ScrollView(this).apply {
            setBackgroundColor(Color.BLACK)
            isFillViewport = true
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(64, 96, 64, 96)
        }

        val title = TextView(this).apply {
            text = "Anvil & Health Connect"
            textSize = 24f
            setTextColor(Color.WHITE)
            setPadding(0, 0, 0, 24)
        }

        val body = TextView(this).apply {
            text = """
                Anvil is a self-hosted fitness and nutrition app that syncs only with your own server.

                Data Anvil reads from Health Connect:
                • Steps, distance, active & total calories burned
                • Sleep duration & resting heart rate
                • Body weight & body fat percentage
                • Workouts, nutrition, and hydration logs

                Data Anvil can write (only when you enable auto-sync):
                • Completed strength & cardio workout sessions
                • Logged meals & macronutrients
                • Water intake & body weight entries

                Your health data is never sold, shared with advertisers, or sent to third parties. You can revoke any permission at any time in Health Connect settings.
            """.trimIndent()
            textSize = 15f
            setTextColor(Color.parseColor("#D8D0C8"))
            setLineSpacing(8f, 1.15f)
            setPadding(0, 0, 0, 48)
        }

        val closeBtn = Button(this).apply {
            text = "Close"
            setTextColor(Color.parseColor("#1B2023"))
            setBackgroundColor(Color.parseColor("#EDEFEA"))
            gravity = Gravity.CENTER
            setOnClickListener { finish() }
        }

        container.addView(title)
        container.addView(body)
        container.addView(closeBtn)
        root.addView(container)
        setContentView(root)
    }
}
