// The latest signed Android app, published by GitHub Actions on every merge.
export const APK_URL = "https://github.com/pendragonman/kobopath/releases/download/android-latest/kobopath.apk";
export const isAndroid = () => typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
