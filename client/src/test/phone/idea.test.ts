import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneIdeaDraft } from "../../components/phone/PhoneIdeaDraft";
import { FakeApi } from "../fake_api";

describe("phone idea", () => {
    let api: FakeApi;
    let draft: PhoneIdeaDraft;

    beforeEach(() => {
        vi.useFakeTimers();
        api = new FakeApi();
        draft = new PhoneIdeaDraft(api, FakeApi.REPO_ID);
    });

    afterEach(() => vi.useRealTimers());

    const text = async () => (await api.openDocument(FakeApi.REPO_ID, draft.path!)).text;

    it("makes no file for an empty idea", async () => {
        const create = vi.spyOn(api, "createIdea");
        draft.write("  \n ");
        await vi.advanceTimersByTimeAsync(PhoneIdeaDraft.DELAY);
        await draft.close();

        expect(create).not.toHaveBeenCalled();
        expect(draft.path).toBeNull();
    });

    it("saves into one file while the person types", async () => {
        const create = vi.spyOn(api, "createIdea");
        draft.write("Plant more basil");
        await vi.advanceTimersByTimeAsync(PhoneIdeaDraft.DELAY);
        expect(await text()).toBe("Plant more basil");

        draft.write("Plant more basil by the door");
        await vi.advanceTimersByTimeAsync(PhoneIdeaDraft.DELAY);

        expect(await text()).toBe("Plant more basil by the door");
        expect(create).toHaveBeenCalledTimes(1);
    });

    it("removes the file when all of the text is taken out", async () => {
        const remove = vi.spyOn(api, "deleteEntry");
        draft.write("Water");
        await draft.flush();
        const path = draft.path;
        draft.write("");
        await draft.close();

        expect(remove).toHaveBeenCalledWith(FakeApi.REPO_ID, path);
    });
});
