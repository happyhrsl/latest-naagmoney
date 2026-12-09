module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    env: {
      production: {
        plugins: [
          // Security playbook Layer 2/4 (build obfuscation + semantic
          // stripping): release builds drop console.* debug output. warn,
          // error and info survive on purpose — crash diagnostics need
          // warn/error, and the [Build] NM_BUILD_ID marker uses console.info
          // so a stale cached bundle can still be identified in bug reports.
          ['transform-remove-console', { exclude: ['warn', 'error', 'info'] }],
        ],
      },
    },
  };
};
