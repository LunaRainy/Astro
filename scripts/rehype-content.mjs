import { deployment } from './deployment.mjs';

/** Prepare Markdown links, images and scrollable tables before HTML reaches the browser. */
export default function contentAssets() {
  const { base } = deployment();
  const resolve = (url) =>
    typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith(base)
      ? base + url.slice(1)
      : url;
  return (tree) => {
    let tableNumber = 0;
    function walk(node, parent, index) {
      if (node.type === 'element') {
        const props = (node.properties ||= {});
        if (node.tagName === 'table' && parent) {
          tableNumber++;
          const classes = parent.properties?.className ?? [];
          const wrapped = (Array.isArray(classes) ? classes : classes.split(/\s+/)).includes(
            'table-scroll',
          );
          if (!wrapped) {
            parent.children[index] = {
              type: 'element',
              tagName: 'div',
              properties: {
                className: ['table-scroll'],
                tabIndex: 0,
                role: 'region',
                'aria-label': `表格 ${tableNumber}，可左右滚动`,
              },
              children: [node],
            };
          }
        }
        if (node.tagName === 'img') {
          props.src = resolve(props.src);
          props.loading ||= 'lazy';
          props.decoding ||= 'async';
        }
        if (node.tagName === 'a') {
          props.href = resolve(props.href);
          if (/^https?:\/\//.test(props.href || '')) {
            props.target = '_blank';
            props.rel = ['noopener', 'noreferrer'];
          }
        }
      }
      node.children?.forEach((child, position) => walk(child, node, position));
    }
    walk(tree);
  };
}
