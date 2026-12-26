import type { APIRoute, InferGetStaticPropsType } from 'astro';
import { site } from '../../config/site';
import { publishedPosts } from '../../lib/content';
import { formatDate } from '../../lib/dates';
import { renderShareImage } from '../../../scripts/render-share-image.mjs';

export async function getStaticPaths() {
  return (await publishedPosts()).map(({ id, data }) => ({
    params: { id },
    props: {
      title: data.title,
      category: data.category,
      date: formatDate(data.publishedAt),
    },
  }));
}

export const GET: APIRoute<InferGetStaticPropsType<typeof getStaticPaths>> = async ({ props }) => {
  const png = await renderShareImage({ ...props, author: site.author, site: site.title });
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
