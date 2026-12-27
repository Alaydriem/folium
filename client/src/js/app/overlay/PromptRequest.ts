export interface PromptRequest {
    title: string;
    value: string;
    action: string;
    body?: string;
    cancel?: string;
}
