/** Editorial bindings for posts which only cite a redirect or secondary source.
 * Do not unwrap arbitrary redirects and never reuse these facts for a different post.
 */
const KOR_POST = 'https://t.me/knto_alpha/114';
const KOR_ANNOUNCEMENT = 'https://www.gate.com/help/annlist/others/102569';

export function reviewedLaunchpool(postUrl: string | undefined, text: string) {
  if (postUrl !== KOR_POST) return undefined;
  // Require both the original project/event and the actual Chinese staking
  // instruction. If the original post is substantially edited, fail closed.
  if (!/^.{0,12}\u3010KOR Protocol\u3011\s*Gate Launchpool\b/iu.test(text) ||
      !/(?:\u8d28\u62bc|\u8cea\u62bc)\s*USDT\s*\/\s*GT\s*\/\s*KOR\b/i.test(text)) return undefined;
  return {
    project: 'KOR Protocol',
    projectDomain: 'korprotocol.io',
    ticker: 'KOR',
    url: KOR_ANNOUNCEMENT,
    summary: 'Gate Launchpool #385. Staking required: USDT, GT, or KOR. Not a free claim.',
    cost: 'Staking required (capital needed)',
    deadline: '2026-12-04T14:00:00Z',
    rewardPool: '36,000,000 KOR',
  };
}
