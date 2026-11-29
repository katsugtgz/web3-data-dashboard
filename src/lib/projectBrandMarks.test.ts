import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { resolveReviewedProjectMark, usesProjectFallbackOnly } from './projectBrandMarks';
import { resolveEntityVisual } from './visualAssets';

const expectedFiles = [
  ['make-fun.svg', '561e7b3e6081cd177e533dd46b791f472bdfe4b84d63cb03565f3bb5515b7ab6'],
  ['elgora.svg', '02085500cb7ed210aab968ce9d18ed4bb0e8fa9799a536536f14e91285bbcf10'],
  ['giwa.svg', 'a7b771f3a58613b37522f92833d17c3ba76b537cfbcc0f68b191ad80a101d5f3'],
] as const;

describe('reviewed first-party project marks', () => {
  test('requires both a canonical project name and a reviewed HTTPS host', () => {
    expect(resolveReviewedProjectMark({ name: 'Make', domain: 'make.fun' })).toBe('/project-marks/make-fun.svg');
    expect(resolveReviewedProjectMark({ name: 'Elgora', url: 'https://docs.elgora.ai/docs' })).toBe('/project-marks/elgora.svg');
    expect(resolveReviewedProjectMark({ name: 'GIWA Sepolia Playground', url: 'https://sepolia-playground.giwa.io/' })).toBe('/project-marks/giwa.svg');
    expect(resolveReviewedProjectMark({ name: 'GIWA' })).toBeNull();
    expect(resolveReviewedProjectMark({ name: 'GIWA', url: 'https://giwa.io.example/' })).toBeNull();
    expect(resolveReviewedProjectMark({ name: 'GIWA', url: 'https://user@giwa.io/' })).toBeNull();
    expect(resolveReviewedProjectMark({ name: 'GIWA', url: 'http://giwa.io/' })).toBeNull();
    expect(resolveReviewedProjectMark({ name: 'Other', url: 'https://giwa.io/' })).toBeNull();
    expect(resolveReviewedProjectMark({ name: 'GIWA', domain: 'giwa.io', allowReviewedMark: false })).toBeNull();
  });

  test('retains project-specific defaults when the reviewed mark is unavailable or reserved', () => {
    const gensyn = { name: 'Gensyn', url: 'https://www.gensyn.ai/community', img: 'https://brand.gensyn.ai/logos/symbol.svg' };
    expect(usesProjectFallbackOnly(gensyn)).toBe(true);
    expect(resolveReviewedProjectMark(gensyn)).toBeNull();
    expect(resolveEntityVisual(gensyn)).toMatchObject({ imageUrls: [], reviewedMark: null, monogram: 'GE' });
    const unknown = resolveEntityVisual({ name: 'Unknown Protocol' });
    expect(unknown.reviewedMark).toBeNull();
    expect(unknown.monogram).toBe('UP');
  });

  for (const [file, digest] of expectedFiles) {
    test(`${file} is the reviewed byte-exact SVG`, async () => {
      const local = Bun.file(new URL(`../../public/project-marks/${file}`, import.meta.url));
      const data = await local.arrayBuffer();
      expect(createHash('sha256').update(new Uint8Array(data)).digest('hex')).toBe(digest);
      expect(await local.text()).not.toMatch(/<!|<script|<foreignObject|<image\b|<use\b|\son\w+=|\b(?:href|src)=/i);
    });
  }
});
