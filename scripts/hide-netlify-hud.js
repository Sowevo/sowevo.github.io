/* global hexo */
'use strict';

hexo.extend.injector.register('body_end', () => {
  return '<style>#nl-hud-frame,#nl-badge-frame{display:none!important;}</style><div id="nl-hud-frame" hidden></div>';
}, 'default');
