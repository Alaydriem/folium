import type { PanelRequest } from "./PanelRequest";

export interface PanelState extends PanelRequest {
    id: number;
    sheet: boolean;
}
