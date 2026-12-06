package com.rd.controller

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin(permissions = [Permission(strings = ["android.permission.ACCESS_LOCAL_NETWORK"], alias = "localNetwork")])
class NetworkPermissionPlugin(private val activity: Activity) : Plugin(activity) {
    private val preferences by lazy { activity.getSharedPreferences("network-access", Context.MODE_PRIVATE) }
    private fun required() = Build.VERSION.SDK_INT >= 37 && activity.applicationInfo.targetSdkVersion >= 37

    @Command
    fun check(invoke: Invoke) {
        val required = required()
        invoke.resolve(JSObject().apply {
            put("required", required)
            put("granted", !required || getPermissionState("localNetwork") == PermissionState.GRANTED)
            put("requested", preferences.getBoolean("requested", false))
        })
    }

    @Command
    fun request(invoke: Invoke) {
        if (!required() || getPermissionState("localNetwork") == PermissionState.GRANTED) { check(invoke); return }
        preferences.edit().putBoolean("requested", true).apply()
        requestPermissionForAlias("localNetwork", invoke, "permissionResult")
    }

    @PermissionCallback
    fun permissionResult(invoke: Invoke) { check(invoke) }

    @Command
    fun settings(invoke: Invoke) {
        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}")))
        check(invoke)
    }
}
