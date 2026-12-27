export interface ConfirmRequest {
    title: string;
    body: string;
    action: string;
    danger?: boolean;
    // The label of the button that answers no.
    cancel?: string;
}
