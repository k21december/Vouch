export async function complete({
    system,
    user,
    maxTokens,
    fetchImpl = globalThis.fetch,
}: {
    system: string;
    user: string;
    maxTokens: number;
    fetchImpl?: typeof fetch;
}): Promise<string | null> {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey.trim() === "") {
        return null;
    }

    const model = process.env.AI_MODEL || "claude-haiku-5-5";
    const url = "https://api.anthropic.com/v1/messages";

    const body = {
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000);

    try {
        const response = await fetchImpl(url, {
            method: "POST",
            headers: {
                "x-api-key": apiKey,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
            console.error("[ai]", response.status);
            return null;
        }

        const data = (await response.json()) as {
            content: Array<{ type: string; text: string }>;
        };

        const text = data.content
            .filter((block) => block.type === "text")
            .map((block) => block.text)
            .join("");

        return text;
    } catch (error) {
        clearTimeout(timeoutId);
        const message = error instanceof Error ? error.message : "unknown";
        console.error("[ai]", message);
        return null;
    }
}