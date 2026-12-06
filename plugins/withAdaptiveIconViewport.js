const path = require('path');
const { XML, withFinalizedMod } = require('expo/config-plugins');

// The square artwork fits the visible 72 dp of Android's 108 dp adaptive layer.
const VIEWPORT_INSET = '16.6667%';

module.exports = (config) =>
  withFinalizedMod(config, [
    'android',
    async (modConfig) => {
      const adaptiveIconDirectory = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'mipmap-anydpi-v26'
      );

      await Promise.all(
        ['ic_launcher.xml', 'ic_launcher_round.xml'].map(async (filename) => {
          const iconPath = path.join(adaptiveIconDirectory, filename);
          const xml = await XML.readXMLAsync({ path: iconPath });
          const icon = xml['adaptive-icon'];
          const drawable = icon.foreground[0].$['android:drawable'];

          icon.foreground = [
            {
              inset: [{ $: { 'android:drawable': drawable, 'android:inset': VIEWPORT_INSET } }],
            },
          ];

          await XML.writeXMLAsync({ path: iconPath, xml });
        })
      );

      return modConfig;
    },
  ]);
