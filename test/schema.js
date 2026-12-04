// Validates values against a definition of events.schema.json, e.g. check('ClientEvent', body).
import { readFileSync } from 'node:fs';
import { Validator } from '@cfworker/json-schema';

export const schema = JSON.parse(readFileSync(new URL('../events.schema.json', import.meta.url), 'utf8'));

const validators = new Map();

export function check(def, value) {
  if (!schema.$defs[def]) throw new Error(`no definition ${def}`);
  let v = validators.get(def);
  if (!v) {
    v = new Validator({ $ref: `${schema.$id}#/$defs/${def}` }, '2020-12', false);
    v.addSchema(schema);
    validators.set(def, v);
  }
  const r = v.validate(value);
  if (r.valid) return null;
  return r.errors.map(e => `${e.instanceLocation} ${e.error}`).join('\n');
}
