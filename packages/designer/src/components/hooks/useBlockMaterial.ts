import { ref, watch, type ComputedRef } from 'vue';
import type { MaterialDescription, NodeModel } from '@vtj/core';
import type { Assets } from '../../framework/assets';

export function useBlockMaterial(
  node: ComputedRef<NodeModel | null>,
  assets: Assets
) {
  const material = ref<MaterialDescription>();

  watch(
    node,
    async (selected, _, onCleanup) => {
      material.value = undefined;
      if (!selected?.from) return;

      let active = true;
      onCleanup(() => {
        active = false;
      });
      const resolved = await assets.getBlockMaterial(selected.from);
      if (active) material.value = resolved || undefined;
    },
    { immediate: true, flush: 'sync' }
  );

  return material;
}
