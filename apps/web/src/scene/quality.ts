// M20 20.2d: the active 3D quality preset, handed down the scene (provided inside the Canvas).
import { createContext, useContext } from "react";
import { QUALITY, type QualitySettings } from "../perf/quality";

export const QualityContext = createContext<QualitySettings>(QUALITY.balanced);
export const useQualitySettings = () => useContext(QualityContext);
