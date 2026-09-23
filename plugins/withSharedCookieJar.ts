import { type ConfigPlugin, withMainApplication } from "expo/config-plugins";

const IMPORTS = `import android.webkit.CookieManager
import com.facebook.react.modules.network.ForwardingCookieHandler
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.modules.network.ReactCookieJarContainer
import okhttp3.JavaNetCookieJar`;

// Share the WebView cookie store with every OkHttpClientProvider consumer, so
// reverse-proxy session cookies also apply to image loads (expo-image).
// ReactCookieJarContainer is required because NetworkingModule casts to it.
const FACTORY = `    OkHttpClientProvider.setOkHttpClientFactory(
      OkHttpClientFactory {
        OkHttpClientProvider.createClientBuilder(this)
          .cookieJar(
            ReactCookieJarContainer().apply {
              setCookieJar(JavaNetCookieJar(ForwardingCookieHandler()))
            }
          )
          .addInterceptor { chain ->
            val request = chain.request()
            val webViewCookie =
              runCatching { CookieManager.getInstance().getCookie(request.url.toString()) }
                .getOrNull()
            if (webViewCookie != null && request.header("Cookie") == null) {
              chain.proceed(request.newBuilder().header("Cookie", webViewCookie).build())
            } else {
              chain.proceed(request)
            }
          }
          .build()
      }
    )`;

const withSharedCookieJar: ConfigPlugin = (config) =>
  withMainApplication(config, (mod) => {
    let src = mod.modResults.contents;
    if (src.includes("setOkHttpClientFactory")) return mod;

    const onCreate = /(override fun onCreate\(\) \{\n\s*super\.onCreate\(\))/;
    if (!/^package .*$/m.test(src) || !onCreate.test(src)) {
      throw new Error(
        "withSharedCookieJar: MainApplication.kt has no package line or onCreate() to patch",
      );
    }
    src = src.replace(/^(package .*)$/m, `$1\n\n${IMPORTS}`);
    src = src.replace(onCreate, `$1\n${FACTORY}`);

    mod.modResults.contents = src;
    return mod;
  });

export default withSharedCookieJar;
