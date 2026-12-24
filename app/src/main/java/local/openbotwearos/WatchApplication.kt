package local.openbotwearos

import android.app.Application
import android.net.http.HttpResponseCache
import java.io.File

private const val CACHE_BYTES = 5_000_000L

class WatchApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        HttpResponseCache.install(File(cacheDir, "http"), CACHE_BYTES)
        Bridge.connection = settings.connection
    }
}
