import { CADENCE_LABEL } from "../../format.ts";
import { t } from "../../text.ts";

export const cadenceLabel = (cadence: string) => (cadence === "once" ? t("cadence.once") : (CADENCE_LABEL[cadence] ?? cadence));
