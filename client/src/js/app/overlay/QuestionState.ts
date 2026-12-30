export interface QuestionState {
    id: number;
    kind: "confirm" | "prompt";
    title: string;
    body: string;
    action: string;
    cancel: string;
    danger: boolean;
    value: string;
    sheet: boolean;
    stays?: boolean;
    // True for the action button, with the text of the field.
    answer: (yes: boolean, value: string) => void;
}
