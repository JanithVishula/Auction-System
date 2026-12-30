const API = `http://127.0.0.1:${process.env.MAILPIT_WEB_PORT ?? '8025'}/api/v1`;

const search = (to: string) => `${API}/search?query=${encodeURIComponent(`to:"${to}"`)}`;

/** Emails in the test inbox for one address. Tests use a new address each time. */
export async function emailsTo(to: string): Promise<{ subject: string; text: string }[]> {
  const found = (await (await fetch(search(to))).json()) as {
    messages: { ID: string; Subject: string }[];
  };
  return Promise.all(
    found.messages.map(async ({ ID, Subject }) => {
      const message = (await (await fetch(`${API}/message/${ID}`)).json()) as { Text: string };
      return { subject: Subject, text: message.Text };
    }),
  );
}

export async function deleteEmailsTo(to: string): Promise<void> {
  await fetch(search(to), { method: 'DELETE' });
}
