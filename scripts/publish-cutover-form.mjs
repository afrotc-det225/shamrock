// Apply one reviewed Form batch during the production maintenance window.
import {readFile, writeFile} from 'node:fs/promises';
import {importDigest} from './lib/import-capture.mjs';
import {attendanceNavigationPlan, publishClosedForm} from './lib/native-form-publisher.mjs';

async function main() {
  const [packetPath, manifestPath, approvedPacketSha256, role, receiptPath, scriptId] = process.argv.slice(2);
  if (!receiptPath || !['attendance','excusals','directory'].includes(role))
    throw new Error('Expected packet, manifest, approved packet hash, Form role and receipt path');
  const [packet, manifest] = await Promise.all([packetPath, manifestPath].map(async path => JSON.parse(await readFile(path, 'utf8'))));
  if (packet.formatVersion !== 1 || importDigest(packet) !== approvedPacketSha256 ||
      importDigest(manifest) !== packet.manifestSha256)
    throw new Error('Cutover packet or manifest digest differs');
  if (scriptId && (role !== 'attendance' || !/^[\w-]+$/.test(scriptId))) throw new Error('Invalid Attendance script binding');
  const originals = manifest.resources.filter(r => r.kind === 'form' && r.role === (role === 'excusals' ? 'excusal' : role));
  if (originals.length !== 1) throw new Error('Expected one original Form for this role');
  const formId = originals[0].providerId;
  if (!/^[\w-]+$/.test(formId)) throw new Error('Invalid Form identity');
  const parts = [];
  for await (const chunk of process.stdin) parts.push(chunk);
  const token = Buffer.concat(parts).toString('utf8').trim();
  if (!token || /\s/.test(token)) throw new Error('Expected a short-lived access token on stdin');
  const headers = {Authorization: 'Bearer ' + token, 'Content-Type':'application/json'};
  if (process.env.GOOGLE_CLOUD_QUOTA_PROJECT) headers['X-Goog-User-Project'] = process.env.GOOGLE_CLOUD_QUOTA_PROJECT;
  const url = 'https://forms.googleapis.com/v1/forms/' + formId;
  async function google(suffix, options) {
    const response = await fetch(url + suffix, {headers, redirect:'error', ...options});
    if (!response.ok) throw new Error('Google Forms HTTP ' + response.status);
    return response.json();
  }
  const plan = packet.forms[role];
  const receipt = await publishClosedForm({plan, formId, planSha256:importDigest(plan),
    read: () => google('', {method:'GET'}),
    apply: (_, batch) => google(':batchUpdate', {method:'POST', body:JSON.stringify(batch)})});
  if (scriptId) {
    receipt.navigation = attendanceNavigationPlan(plan, await google('', {method:'GET'}), scriptId);
  }
  const serialized = JSON.stringify(receipt);
  try {
    await writeFile(receiptPath, serialized, {flag:'wx', mode:0o600});
  } catch (error) {
    if (error.code !== 'EEXIST' || await readFile(receiptPath,'utf8') !== serialized) throw error;
  }
  console.log('Verified the closed ' + role + ' Form against the reviewed packet.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
