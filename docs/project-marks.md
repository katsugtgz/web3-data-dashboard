# Project mark provenance

These are project identifiers, not Web3 Radar branding, endorsements, or sponsorships. The public assets are unmodified first-party SVGs, reviewed for inert vector markup and served as images. They are never injected as inline markup. Use on a neutral light background and retain the built-in project-specific fallback if a file fails to load.

| Project | Verified source | Local asset SHA-256 |
| --- | --- | --- |
| make.fun | [Press kit](https://make.fun/press), [light mark](https://make.fun/press/mark.svg), [checksum manifest](https://make.fun/press/manifest.json) | `561e7b3e6081cd177e533dd46b791f472bdfe4b84d63cb03565f3bb5515b7ab6` |
| Elgora | [Official site](https://elgora.ai/) linked [app icon](https://elgora.ai/icon.svg?icon.1dbrxvx4qfd1j.svg) | `02085500cb7ed210aab968ce9d18ed4bb0e8fa9799a536536f14e91285bbcf10` |
| GIWA | [Official brand resources and usage policy](https://giwa.io/brand), [brand kit](https://giwa.io/files/giwa_brand_kit_1007.zip), member `svg/GIWA_Symbol_Red_WhiteBg.svg` | `a7b771f3a58613b37522f92833d17c3ba76b537cfbcc0f68b191ad80a101d5f3` |
| Gensyn | [Terms §6.1](https://www.gensyn.ai/terms-of-service) require permission; [brand tool](https://brand.gensyn.ai/) does not state a grant for an independent directory. A project-specific geometric emblem is used, not a copied mark. | No bundled mark |

The reviewed allowlist requires both an exact canonical name or documented alias and a vetted HTTPS hostname. Matching a display name alone does not confer authenticity. The existing upstream image and fallback pipeline remains in place elsewhere; its images are not represented as part of this audited set.

Cards without an upstream logo fall back to the project's own published favicon, requested at runtime from a public favicon cache (`https://www.google.com/s2/favicons?domain=<registrable host>&sz=64`) and rendered as a plain `img` element. Google's default globe and icons under 32 px are rejected at load and the geometric emblem is shown instead. Known platform, shortener, exchange, form, and shared-hosting hosts never feed this fallback (`HOST_ICON_BLOCKED_DOMAINS` in `src/lib/visualAssets.ts`); the list can miss a new host. These icons are project-published identifiers cached by a third party, never copied into this repository, and not part of the audited set above.
