import DefaultTheme from 'vitepress/theme';
import { useData, useRoute } from 'vitepress';
import { dataSymbol } from 'vitepress/dist/client/app/data.js';
import { computed, defineComponent, h, provide } from 'vue';
import versions from '../versions.json';
import './latest.css';

const VersionedLayout = defineComponent({
  setup(_props, { slots }) {
    const data = useData();
    const route = useRoute();
    const theme = computed(() => {
      const folder = route.path.match(/^\/(next|v\d+\.\d+\.\d+)(?:\/|$)/)?.[1];
      const prefix = folder ? '/' + folder : '';
      const version = folder === 'next' && versions.next ? versions.next + ' (Unreleased)' : folder;
      const nav = data.theme.value.nav?.map((item) => {
        if ('link' in item && ['Guide', 'Validation & OpenAPI', 'Operations'].includes(item.text)) {
          return { ...item, link: `${prefix}${item.link}` };
        }
        if ('items' in item && item.text === versions.latest) {
          return { ...item, text: version ?? item.text };
        }
        return item;
      });
      return { ...data.theme.value, nav };
    });
    provide(dataSymbol, { ...data, theme });
    return () => h(DefaultTheme.Layout, null, slots);
  },
});

export default { extends: DefaultTheme, Layout: VersionedLayout };
