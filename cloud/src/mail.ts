/**
 * Owner alerts by email, through Cloudflare Email Routing's send-email binding. The binding can
 * only send to the one verified address it's configured with (cloudflare.config.ts), so this
 * can't email anyone else.
 */
import { EmailMessage } from "cloudflare:email";
import type { Mailer } from "./storage.ts";

export const ALERT_FROM = "alerts@portable.parts";

export function ownerMailer(binding: SendEmail, to: string): Mailer {
	return {
		async send(subject, text) {
			const raw = [
				`From: Portable Parts Cloud <${ALERT_FROM}>`,
				`To: ${to}`,
				`Subject: ${subject.replace(/[\r\n]+/g, " ")}`,
				`Date: ${new Date().toUTCString()}`,
				`Message-ID: <${crypto.randomUUID()}@portable.parts>`,
				"MIME-Version: 1.0",
				"Content-Type: text/plain; charset=utf-8",
				"Content-Transfer-Encoding: 8bit",
				"",
				text,
			].join("\r\n");
			await binding.send(new EmailMessage(ALERT_FROM, to, raw));
		},
	};
}
