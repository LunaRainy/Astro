// Keep words split by inline emphasis intact, separate blocks and table cells.
const blocks = new Set([
  'root',
  'blockquote',
  'list',
  'listItem',
  'table',
  'tableRow',
  'footnoteDefinition',
  'mdxJsxFlowElement',
]);

// Extract before highlighting and MDX compilation so link targets, JSX attributes,
// imports and expressions never become searchable code.
function visibleText(node) {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'code':
    case 'inlineMath':
    case 'math':
      return node.value;
    case 'image':
    case 'imageReference':
      return node.alt || '';
    case 'break':
      return ' ';
    default:
      if (!node.children || node.name === 'script' || node.name === 'style') return '';
      return node.children.map(visibleText).join(blocks.has(node.type) ? ' ' : '');
  }
}

export default function searchText() {
  return (tree, file) => {
    file.data.astro.frontmatter.searchText = visibleText(tree).replace(/\s+/g, ' ').trim();
  };
}
