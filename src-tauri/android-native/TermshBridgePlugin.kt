package com.wworm92.termsh

import android.app.Activity
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.OpenableColumns
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

class TermshUpdateFileProvider : FileProvider()

@InvokeArg
class InstallArgs {
    lateinit var fileName: String
    lateinit var version: String
}

@InvokeArg
class CopyArgs {
    lateinit var uri: String
    lateinit var path: String
}

@InvokeArg
class RemoteFullscreenArgs {
    var enabled: Boolean = false
}

@TauriPlugin
class TermshBridgePlugin(private val activity: Activity) : Plugin(activity) {
    private var previousRemoteOrientation: Int? = null

    @Command
    fun remoteFullscreen(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                val args = invoke.parseArgs(RemoteFullscreenArgs::class.java)
                if (args.enabled) {
                    if (previousRemoteOrientation == null) previousRemoteOrientation = activity.requestedOrientation
                    activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                } else {
                    previousRemoteOrientation?.let { activity.requestedOrientation = it }
                    previousRemoteOrientation = null
                }
                answer(invoke, "ok")
            } catch (e: Exception) { invoke.reject(e.message ?: "Cannot change remote desktop orientation") }
        }
    }

    private fun answer(invoke: Invoke, status: String) {
        invoke.resolve(JSObject().apply { put("status", status) })
    }

    @Command
    @Suppress("DEPRECATION")
    fun storageStatus(invoke: Invoke) {
        try {
            val status = when {
                Build.VERSION.SDK_INT < 30 -> "unsupported"
                Environment.isExternalStorageManager() -> "granted"
                else -> "permission_required"
            }
            invoke.resolve(JSObject().apply {
                put("status", status)
                if (status == "granted") put("path", Environment.getExternalStorageDirectory().canonicalPath)
            })
        } catch (e: Exception) { invoke.reject(e.message ?: "Cannot inspect storage access") }
    }

    @Command
    fun requestStorageAccess(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                if (Build.VERSION.SDK_INT < 30) { answer(invoke, "unsupported"); return@runOnUiThread }
                if (Environment.isExternalStorageManager()) { answer(invoke, "granted"); return@runOnUiThread }
                try {
                    activity.startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                        Uri.parse("package:" + activity.packageName)))
                } catch (_: android.content.ActivityNotFoundException) {
                    activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
                }
                answer(invoke, "permission_required")
            } catch (e: Exception) { invoke.reject(e.message ?: "Cannot open Android storage settings") }
        }
    }

    @Command
    fun prepareInstall(invoke: Invoke) {
        activity.runOnUiThread {
            try {
                if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
                    activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.packageName)))
                    answer(invoke, "permission_required")
                } else answer(invoke, "ready")
            } catch (e: Exception) { invoke.reject(e.message ?: "Cannot request installation permission") }
        }
    }

    @Suppress("DEPRECATION")
    private fun certs(info: PackageInfo): Set<List<Byte>> {
        val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        return signatures?.map { it.toByteArray().toList() }?.toSet() ?: emptySet()
    }

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

    @Command
    @Suppress("DEPRECATION")
    fun installApk(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(InstallArgs::class.java)
            require(args.fileName.matches(Regex("termsh-[0-9]+\\.[0-9]+\\.[0-9]+\\.apk")))
            val dir = File(activity.cacheDir, "updates").canonicalFile
            val apk = File(dir, args.fileName).canonicalFile
            require(apk.parentFile == dir && apk.isFile) { "Update APK is missing" }
            val pm = activity.packageManager
            val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            val installed = pm.getPackageInfo(activity.packageName, flags)
            val candidate = pm.getPackageArchiveInfo(apk.absolutePath, flags)
                ?: throw IllegalArgumentException("Invalid APK")
            require(candidate.packageName == activity.packageName) { "Unexpected APK package" }
            require(candidate.versionName == args.version && versionCode(candidate) > versionCode(installed)) { "Unexpected APK version" }
            val expected = certs(installed)
            require(expected.isNotEmpty() && certs(candidate) == expected) { "The update signing certificate does not match" }

            activity.runOnUiThread {
                try {
                    val uri = FileProvider.getUriForFile(activity, activity.packageName + ".updates", apk)
                    val intent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(uri, "application/vnd.android.package-archive")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    activity.startActivity(intent)
                    answer(invoke, "installer_opened")
                } catch (e: Exception) { invoke.reject(e.message ?: "Cannot open Android installer") }
            }
        } catch (e: Exception) { invoke.reject(e.message ?: "Invalid update") }
    }

    @Command
    fun importFile(invoke: Invoke) {
        Thread {
            var target: File? = null
            try {
                val args = invoke.parseArgs(CopyArgs::class.java)
                val uri = Uri.parse(args.uri)
                require(uri.scheme == "content") { "Select a file using the Android file picker" }
                val resolver = activity.contentResolver
                var name = "imported-file"
                resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) name = it.getString(0) ?: name
                }
                name = name.replace('/', '_').replace('\\', '_').replace('\u0000', '_').take(180)
                if (name.isBlank() || name == "." || name == "..") name = "imported-file"
                val root = File(args.path).canonicalFile
                require(root.isDirectory)
                for (i in 0..999) {
                    val candidate = File(root, if (i == 0) name else "$i-$name")
                    if (candidate.createNewFile()) { target = candidate; break }
                }
                val output = target ?: throw IllegalStateException("Cannot allocate file")
                resolver.openInputStream(uri)?.use { input ->
                    output.outputStream().use { input.copyTo(it) }
                } ?: throw IllegalArgumentException("Cannot read selected file")
                answer(invoke, "copied")
            } catch (e: Exception) {
                target?.delete()
                invoke.reject(e.message ?: "Cannot import file")
            }
        }.start()
    }

    @Command
    fun exportFile(invoke: Invoke) {
        Thread {
            try {
                val args = invoke.parseArgs(CopyArgs::class.java)
                val uri = Uri.parse(args.uri)
                require(uri.scheme == "content") { "Select a destination using the Android file picker" }
                val input = File(args.path)
                require(input.isFile)
                activity.contentResolver.openOutputStream(uri, "wt")?.use { out ->
                    input.inputStream().use { it.copyTo(out) }
                } ?: throw IllegalArgumentException("Cannot open destination")
                answer(invoke, "copied")
            } catch (e: Exception) { invoke.reject(e.message ?: "Cannot export file") }
        }.start()
    }
}
