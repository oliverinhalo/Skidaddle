import { type IncomingMessage, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Mail { to: string; subject: string; text: string; html: string }
export interface Checkout { id: string; checkout_reference: string; amount: number; currency: string; merchant_code: string; redirect_url: string; return_url: string; status: 'PENDING' | 'PAID' | 'FAILED' }

const body = async (req: IncomingMessage) => JSON.parse(Buffer.concat(await req.toArray()).toString());

/** Takes the place of the services that send email and take payments, so that tests reach neither. `model.ts` sends the Worker here. */
export async function outside() {
  const mails: Mail[] = [];
  const checkouts: Checkout[] = [];
  const is = { emailDown: false, paymentsDown: false };
  const server = createServer(async (req, res) => {
    const say = (status: number, what: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(what));
    const path = req.url!;
    if (path === '/emails') {
      const mail = await body(req);
      if (is.emailDown) return say(429, { message: 'You have reached your daily email sending quota.' });
      mails.push({ ...mail, to: mail.to[0] });
      return say(200, { id: 'mail' });
    }
    if (is.paymentsDown) return say(500, {});
    if (path === '/v0.1/checkouts') {
      const made: Checkout = { ...(await body(req)), id: `checkout-${checkouts.length + 1}`, status: 'PENDING' };
      checkouts.push(made);
      return say(201, { ...made, hosted_checkout_url: `https://checkout.sumup.com/pay/${made.id}` });
    }
    const found = checkouts.find((it) => path === `/v0.1/checkouts/${it.id}`);
    return found ? say(200, found) : say(404, {});
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    mails, checkouts, is,
    /** The newest code sent to an address. */
    code: (to: string) => mails.findLast((it) => it.to === to && /\d{6}/.test(it.text))?.text.match(/\d{6}/)?.[0] ?? '',
    close: () => void server.close(),
  };
}
