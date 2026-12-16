/* global hexo */
'use strict';

// Convert fenced ```mermaid ... ``` before Hexo's backtick_code_block filter (priority 10)
hexo.extend.filter.register(
  'before_post_render',
  function (data) {
    if (!data.content || data.content.indexOf('```mermaid') === -1) {
      return data;
    }
    data.content = data.content.replace(
      /```mermaid\r?\n([\s\S]*?)```/g,
      '{% mermaid %}\n$1{% endmermaid %}'
    );
    return data;
  },
  9
);

// Mermaid v10/v11 loaded asynchronously via NexT.utils.getScript needs explicit mermaid.run()
hexo.extend.injector.register(
  'body_end',
  `<script>
document.addEventListener('DOMContentLoaded', function () {
  var pres = document.querySelectorAll('pre.mermaid');
  if (!pres.length) return;
  var timer = setInterval(function () {
    if (window.mermaid && typeof window.mermaid.run === 'function') {
      clearInterval(timer);
      if (!document.querySelector('pre.mermaid svg')) {
        window.mermaid.run({ querySelector: 'pre.mermaid' });
      }
    }
  }, 100);
  setTimeout(function () { clearInterval(timer); }, 10000);
});
</script>`
);
