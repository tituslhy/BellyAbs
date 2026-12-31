import { createConnector } from './server'

declare const Deno: { env: { get(name: string): string | undefined }; serve(handle: (request: Request) => Promise<Response>): void }

Deno.serve(createConnector((name) => Deno.env.get(name)))
