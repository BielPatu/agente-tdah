// Extends app.json with settings that come from environment variables (.env.local / EAS).

/**
 * Google Sign-In (without Firebase) needs the iOS OAuth client registered as a URL scheme.
 * Android needs no plugin options: it is matched by package name + SHA-1 in Google Cloud.
 */
function withGoogleSignIn(config) {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!iosClientId) return config;
  const iosUrlScheme = `com.googleusercontent.apps.${iosClientId.replace('.apps.googleusercontent.com', '')}`;
  return {
    ...config,
    plugins: [...(config.plugins ?? []), ['@react-native-google-signin/google-signin', { iosUrlScheme }]],
  };
}

module.exports = ({ config }) => withGoogleSignIn(config);
