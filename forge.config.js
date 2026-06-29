const osxSignIdentity = process.env.APPLE_IDENTITY || process.env.CSC_NAME;
const windowsCertFile = process.env.WINDOWS_CERT_FILE || process.env.CSC_LINK;
const windowsCertPassword = process.env.WINDOWS_CERT_PASSWORD || process.env.CSC_KEY_PASSWORD;

module.exports = {
  packagerConfig: {
    asar: true,
    icon: "./assets/icon.ico",
    executableName: "QuO",
    appBundleId: "com.discord.multistatus",
    authors: ["0xlithe"],
    ...(osxSignIdentity
      ? {
          osxSign: {
            identity: osxSignIdentity,
            hardenedRuntime: true,
            "gatekeeper-assess": false,
          },
          osxNotarize: process.env.APPLE_ID
            ? {
                appleId: process.env.APPLE_ID,
                appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
                teamId: process.env.APPLE_TEAM_ID,
              }
            : undefined,
        }
      : {}),
  },
  makers: [
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        name: "QuO",
        authors: "0xlithe",
        description: "QuO — Discord multi-account presence tray app",
        ...(windowsCertFile
          ? {
              certificateFile: windowsCertFile,
              certificatePassword: windowsCertPassword,
            }
          : {}),
      },
    },
    {
      name: "@electron-forge/maker-zip",
      platforms: ["darwin"],
    },
  ],
  publishers: [
    {
      name: "@electron-forge/publisher-github",
      config: {
        repository: {
          owner: "0xlithe",
          name: "statusquo",
        },
        draft: true,
        prerelease: false,
      },
    },
  ],
  plugins: [
    {
      name: "@electron-forge/plugin-fuses",
      config: {
        version: "1",
        resetAdHocDarwinSignature: true,
        runAsNode: false,
        enableCookieEncryption: true,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        enableEmbeddedAsarIntegrityValidation: true,
        onlyLoadAppFromAsar: true,
      },
    },
  ],
};
