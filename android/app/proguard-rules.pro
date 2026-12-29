# 포토 셀렉터 — ProGuard 규칙 (release 는 minifyEnabled false 이지만 기본 파일 유지)
-keepclassmembers class com.latioght.photoselector.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
