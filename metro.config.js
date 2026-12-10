const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);

// Keep the local QA server and its fixtures out of production browser bundles.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && process.env.EXPO_PUBLIC_API_URL && moduleName === '../../api/src/mock/app') {
    return { type: 'empty' };
  }
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
