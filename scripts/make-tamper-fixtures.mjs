#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { access, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { chainHash, sha256Hex } from '../lib/crypto.ts';

function isWithin(parent, candidate) {
  const pathFromParent = relative(parent, candidate);
  return pathFromParent === ''
    || (pathFromParent !== '..'
      && !pathFromParent.startsWith(`..${sep}`)
      && !isAbsolute(pathFromParent));
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

async function writeCase(outputDirectory, name, bytes, manifest, videoName = manifest.video_filename) {
  const caseDirectory = resolve(outputDirectory, name);
  await mkdir(caseDirectory, { recursive: true });
  await writeFile(resolve(caseDirectory, videoName), bytes);
  await writeFile(resolve(caseDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

function changedHexCharacter(value) {
  return `${value[0] === '0' ? '1' : '0'}${value.slice(1)}`;
}

async function main() {
  const [inputArgument, outputArgument, ...extraArguments] = process.argv.slice(2);
  if (!inputArgument || !outputArgument || extraArguments.length > 0) {
    throw new Error(
      'Usage: node --experimental-strip-types scripts/make-tamper-fixtures.mjs <pristine-unzipped-pack-dir> <output-dir>',
    );
  }

  const inputDirectory = resolve(inputArgument);
  const outputDirectory = resolve(outputArgument);
  if (isWithin(inputDirectory, outputDirectory) || isWithin(outputDirectory, inputDirectory)) {
    throw new Error('Input and output directories must not contain one another.');
  }

  const inputStats = await stat(inputDirectory);
  if (!inputStats.isDirectory()) {
    throw new Error('The pristine pack path must be an unzipped directory.');
  }

  const inputFiles = await readdir(inputDirectory, { withFileTypes: true });
  const manifestEntries = inputFiles.filter(entry => entry.isFile() && entry.name === 'manifest.json');
  if (manifestEntries.length !== 1) {
    throw new Error('The input directory must contain exactly one manifest.json.');
  }

  const manifest = JSON.parse(await readFile(resolve(inputDirectory, 'manifest.json'), 'utf8'));
  if (typeof manifest.video_filename !== 'string'
    || !Array.isArray(manifest.chunks)
    || manifest.chunks.length < 2) {
    throw new Error('The pack must contain a named video and at least two manifest chunks.');
  }
  const videoEntries = inputFiles.filter(entry =>
    entry.isFile() && entry.name === manifest.video_filename);
  if (videoEntries.length !== 1) {
    throw new Error(`The input directory must contain exactly one ${manifest.video_filename}.`);
  }

  const originalVideo = new Uint8Array(
    await readFile(resolve(inputDirectory, manifest.video_filename)),
  );
  if (originalVideo.byteLength !== manifest.video_size_bytes) {
    throw new Error('The pristine video size does not match manifest.video_size_bytes.');
  }
  let expectedOffset = 0;
  for (const [index, chunk] of manifest.chunks.entries()) {
    if (chunk.index !== index
      || chunk.offset_bytes !== expectedOffset
      || !Number.isSafeInteger(chunk.size_bytes)
      || chunk.size_bytes <= 0) {
      throw new Error(`Manifest chunk ${index + 1} has invalid contiguous boundaries.`);
    }
    expectedOffset += chunk.size_bytes;
  }
  if (expectedOffset !== originalVideo.byteLength) {
    throw new Error('Manifest chunk sizes do not cover the pristine video.');
  }

  if (await exists(outputDirectory)) {
    const existingEntries = await readdir(outputDirectory);
    if (existingEntries.length > 0) {
      throw new Error('Output directory must be empty; refusing to overwrite existing files.');
    }
  }
  await mkdir(outputDirectory, { recursive: true });

  const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
  try {
    execFileSync(ffmpeg, ['-version'], { stdio: 'ignore' });
  } catch {
    throw new Error('ffmpeg is required for T1 and T2; install it or set FFMPEG to its executable path.');
  }

  const trimDirectory = resolve(outputDirectory, 'T1-trim');
  await mkdir(trimDirectory, { recursive: true });
  execFileSync(ffmpeg, [
    '-y',
    '-ss', '1',
    '-i', resolve(inputDirectory, manifest.video_filename),
    '-c', 'copy',
    resolve(trimDirectory, manifest.video_filename),
  ], { stdio: 'inherit' });
  await writeFile(
    resolve(trimDirectory, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  const filterDirectory = resolve(outputDirectory, 'T2-filter');
  await mkdir(filterDirectory, { recursive: true });
  execFileSync(ffmpeg, [
    '-y',
    '-i', resolve(inputDirectory, manifest.video_filename),
    '-vf', 'eq=brightness=0.1',
    resolve(filterDirectory, manifest.video_filename),
  ], { stdio: 'inherit' });
  await writeFile(
    resolve(filterDirectory, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  const t3a = structuredClone(manifest);
  t3a.chunks[1].chunk_hash = changedHexCharacter(t3a.chunks[1].chunk_hash);
  await writeCase(outputDirectory, 'T3a-chunk-hash-edit', originalVideo, t3a);

  const t3b = structuredClone(manifest);
  t3b.chunks[0].chained_hash = changedHexCharacter(t3b.chunks[0].chained_hash);
  await writeCase(outputDirectory, 'T3b-chain-hash-edit', originalVideo, t3b);

  const t3c = structuredClone(manifest);
  t3c.final_file_hash = changedHexCharacter(t3c.final_file_hash);
  await writeCase(outputDirectory, 'T3c-final-hash-edit', originalVideo, t3c);

  await writeCase(
    outputDirectory,
    'T4-rename-only',
    originalVideo,
    manifest,
    `renamed-copy${extname(manifest.video_filename)}`,
  );
  await writeCase(outputDirectory, 'T5-anchor-offline', originalVideo, manifest);

  const appended = new Uint8Array(originalVideo.byteLength + 1);
  appended.set(originalVideo);
  await writeCase(outputDirectory, 'T6-appended-byte', appended, manifest);

  const t7ChunkIndex = Math.floor(manifest.chunks.length / 2);
  const t7Offset = manifest.chunks[t7ChunkIndex].offset_bytes;
  await writeCase(
    outputDirectory,
    'T7-boundary-truncation',
    originalVideo.subarray(0, t7Offset),
    manifest,
  );

  const rewrittenVideo = new Uint8Array(originalVideo);
  const firstChunk = manifest.chunks[0];
  rewrittenVideo[firstChunk.offset_bytes + Math.floor(firstChunk.size_bytes / 2)] ^= 1;
  const rewrittenManifest = structuredClone(manifest);
  let previousChainedHash = null;
  for (const chunk of rewrittenManifest.chunks) {
    const bytes = rewrittenVideo.subarray(
      chunk.offset_bytes,
      chunk.offset_bytes + chunk.size_bytes,
    );
    chunk.chunk_hash = await sha256Hex(bytes);
    chunk.chained_hash = await chainHash(
      chunk.index,
      bytes,
      rewrittenManifest.case_id,
      rewrittenManifest.start_timestamp,
      previousChainedHash,
    );
    previousChainedHash = chunk.chained_hash;
  }
  rewrittenManifest.final_file_hash = await sha256Hex(rewrittenVideo);
  rewrittenManifest.chain_head = previousChainedHash;
  rewrittenManifest.video_size_bytes = rewrittenVideo.byteLength;
  await writeCase(
    outputDirectory,
    'T8-consistent-manifest-rewrite',
    rewrittenVideo,
    rewrittenManifest,
  );

  console.log(`Created T1-T8 fixture pairs in ${outputDirectory}`);
  console.log(`T7 truncates at chunk ${t7ChunkIndex} (expected N, found ${t7ChunkIndex}).`);
  console.log('Run T8 while the original anchor records are reachable; do not treat these as human test results.');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
