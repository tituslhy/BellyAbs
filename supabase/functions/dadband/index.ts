import { dadBand } from './handler.ts'

Deno.serve((request) => dadBand(request, (name) => Deno.env.get(name), fetch))
