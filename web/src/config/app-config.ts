import { t } from "@/i18n";

import packageJson from "../../package.json";

const name = "Cypher Agent";
const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name,
  version: packageJson.version,
  copyright: `© ${currentYear}, ${name}.`,
  meta: {
    title: name,
    description: t("Console for the LLM-driven autonomous penetration testing system"),
  },
};
