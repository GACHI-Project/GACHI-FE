const { appId, scheme, apiHost, apiPort } = require('./scripts/e2e/config.cjs');

module.exports = ({ config }) => {
  if (process.env.GACHI_E2E === '1') {
    if (process.env.EXPO_PUBLIC_API_BASE_URL !== `http://${apiHost}:${apiPort}`) {
      throw new Error('The Android E2E app requires its loopback fixture API.');
    }
    return {
      ...config,
      name: `${config.name} E2E`,
      scheme,
      android: { ...config.android, package: appId, googleServicesFile: undefined },
      extra: { ...config.extra, eas: undefined },
      plugins: [...(config.plugins ?? []), './plugins/withE2eNetwork'],
    };
  }

  const organization = process.env.SENTRY_ORG;
  const project = process.env.SENTRY_PROJECT;
  if (!organization || !project) return config;

  return {
    ...config,
    plugins: [...(config.plugins ?? []), ['@sentry/react-native/expo', { organization, project }]],
  };
};
