import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import './globals.css';

/*
 * Two families, chosen for what the page is: IBM Plex Sans for words, IBM Plex Mono for
 * every measurement. Plex Mono is used because measurements have to sit in columns that
 * align on the decimal — it ships tabular figures, which the text face does not.
 */
const plexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-plex-sans',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ICP report reader',
  description:
    'Reads an ICP water analysis from any laboratory, normalises the results, and shows the distance from natural seawater.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${plexSans.variable} ${plexMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
