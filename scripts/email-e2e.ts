// Standalone Worker used only to exercise the Email Sending binding end to end.
// Run it with: npx wrangler dev -c wrangler.email-e2e.jsonc
import { sendWelcomeEmail } from "../src/lib/email";

interface E2EEnv {
  EMAIL: SendEmail;
}

export default {
  async fetch(request: Request, env: E2EEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/test") {
      return Response.json(
        { error: "POST /test with {\"to\":\"...\",\"name\":\"...\"}" },
        { status: 404 },
      );
    }

    let body: { to?: string; name?: string };
    try {
      body = (await request.json()) as { to?: string; name?: string };
    } catch {
      return Response.json({ success: false, error: "invalid JSON body" }, { status: 400 });
    }
    if (!body.to) {
      return Response.json({ success: false, error: "missing \"to\"" }, { status: 400 });
    }

    try {
      const response = await sendWelcomeEmail(env as any, body.to, body.name);
      return Response.json({ success: true, messageId: response.messageId, to: body.to });
    } catch (error) {
      if (error instanceof TypeError) {
        return Response.json({ success: false, error: error.message }, { status: 400 });
      }
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      const message = error instanceof Error ? error.message : String(error);
      console.error("Email sending failed:", code, message);
      return Response.json({ success: false, code, error: message }, { status: 502 });
    }
  },
};
