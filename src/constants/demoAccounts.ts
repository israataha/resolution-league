/**
 * Throwaway demo accounts, shown on the sign-in screen.
 * These ship in the JS bundle and git history, so they are public.
 *
 * BEFORE GOING LIVE: delete this file, the "Demo accounts" block in
 * src/app/sign-in.tsx, and rotate/delete the accounts themselves.
 */

export type DemoAccount = { name: string; handle: string; password: string };

// Fill in each password. An empty password only fills the handle.
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { name: 'Brittany', handle: 'brittany-demo.crate.social', password: 'KAZ8rmd_kpy8yvx9dyz' },
  { name: 'Israa', handle: 'israa-demo.crate.social', password: 'wuq8vnf0fmu.vhm2UPX' },
  { name: 'Carter', handle: 'carter-demo.crate.social', password: 'nfu_cgx9jwz.pkv8VKT' },
  { name: 'Joshua', handle: 'joshua-demo.crate.social', password: 'ftg!hrh5EWT-kdt5thj' },
  { name: 'Devyn', handle: 'devyn-demo.crate.social', password: 'tyb4edg0thz8vrd@ATV' },
  { name: 'Shariq', handle: 'shariq-demo.crate.social', password: 'utd4ryr8jxn_umf!NBT' },
  { name: 'Jason', handle: 'jason-demo.crate.social', password: 'MUK-jdc*ndz9cfe0afn' },
  { name: 'Jon', handle: 'jon-demo.crate.social', password: 'vkq7jtd!KGH3zkf1kda' },
  { name: 'Tori', handle: 'tori-demo.crate.social', password: 'JWF2jrc.hzg@ren6qkv' },
];
