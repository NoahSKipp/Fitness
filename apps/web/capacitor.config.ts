import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.anvil.app",
  appName: "Anvil",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    allowMixedContent: true,
    backgroundColor: "#1b2023",
  },
  ios: {
    backgroundColor: "#1b2023",
    contentInset: "never",
  },
};

export default config;
