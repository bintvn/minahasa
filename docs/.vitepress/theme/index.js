import DefaultTheme from 'vitepress/theme';
import { useData, useRoute } from 'vitepress';
import { dataSymbol } from 'vitepress/dist/client/app/data.js';
import { computed, defineComponent, h, provide } from 'vue';
import './latest.css';

const VersionedLayout = defineComponent({
  setup(_props, { slots }) {
    const data = useData();
    const route = useRoute();
    const theme = computed(() => {
      const match = route.path.match(/\/(v0\.0\.[0-5])(?:\/|$)/);
      const version = match?.[1];
      const prefix = version ? `/${version}` : '';
      const nav = data.theme.value.nav?.map((item) => {
        if ('link' in item && ['Guide', 'Validation & OpenAPI', 'Operations'].includes(item.text)) {
          return { ...item, link: `${prefix}${item.link}` };
        }
        if ('items' in item && /^v\d+\.\d+\.\d+$/.test(item.text)) {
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
