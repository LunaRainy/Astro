/** Relative to the site root. SeoHead applies the deployment prefix exactly once. */
export function shareImagePath(id: string) {
  return `og/${id.split('/').map(encodeURIComponent).join('/')}.png`;
}
