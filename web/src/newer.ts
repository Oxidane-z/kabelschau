// A new build published while a page is open takes the files of the page's own build off the server.

/** Whether the server has a newer build than this page. Its page then asks for other scripts than this one
 *  did, and this build's engine is gone with the rest of it. (The query gets past the offline cache.) */
export async function outdated(): Promise<boolean> {
  const mine = document.querySelector('script[type="module"][src]')?.getAttribute('src')
  try {
    const page = mine ? await fetch(new URL('?newest', location.href), { cache: 'no-store' }) : null
    return !!page?.ok && !(await page.text()).includes(mine!)
  } catch { return false }                                  // no network: starting again may do when there is one
}
