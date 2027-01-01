// app.json holds the settings; this only adds the build number, which GitHub
// Actions raises on every release so Android accepts each APK as an update.
module.exports = ({ config }) => ({
  ...config,
  version: process.env.APP_VERSION || config.version,
  android: { ...config.android, versionCode: Number(process.env.ANDROID_VERSION_CODE) || 1 },
});
