const { withAndroidManifest } = require("expo/config-plugins");

/**
 * The camera only scans the reception check-in QR code, and the code can be
 * typed instead. Without this, the CAMERA permission makes Google Play assume
 * camera hardware is required and hide the app from devices without one.
 */
module.exports = function withOptionalCamera(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest["uses-feature"] = [
      ...(manifest["uses-feature"] ?? []).filter(
        (feature) => !feature.$["android:name"].startsWith("android.hardware.camera"),
      ),
      { $: { "android:name": "android.hardware.camera", "android:required": "false" } },
      { $: { "android:name": "android.hardware.camera.autofocus", "android:required": "false" } },
    ];
    return cfg;
  });
};
