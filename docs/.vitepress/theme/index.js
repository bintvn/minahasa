import DefaultTheme from 'vitepress/theme';
import { useData, useRoute } from 'vitepress';
import { dataSymbol } from 'vitepress/dist/client/app/data.js';
import { computed, defineComponent, h, provide } from 'vue';
import versions from '../versions.json';
import LatestLayout from './latest/Layout.vue';

const snapshotLayouts = import.meta.glob('../../{next,v*}/theme/Layout.vue', {
  eager: true,
  import: 'default',
});

const VersionedLayout = defineComponent({
  setup(_props, { slots }) {
    const data = useData();
    const route = useRoute();
    const folder = computed(() => route.path.match(/^\/(next|v\d+\.\d+\.\d+)(?:\/|$)/)?.[1]);
    const theme = computed(() => {
      const prefix = folder.value ? '/' + folder.value : '';
      const version =
        folder.value === 'next' && versions.next ? versions.next + ' (Unreleased)' : folder.value;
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
    return () =>
      h(snapshotLayouts[`../../${folder.value}/theme/Layout.vue`] ?? LatestLayout, null, slots);
  },
});

export default { extends: DefaultTheme, Layout: VersionedLayout };
