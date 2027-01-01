/**
 * v2 Do'kon — rasmni kattalashtirish (dizayn: 45 · ImageViewer).
 *
 * Rasmlar mahsulotning CRM rasmi(lari)dan, to'liq ("contain") ko'rinadi.
 * Masshtab tugmalari (pastda) 100–300% oralig'ida 50% qadam bilan
 * ishlaydi; ochilganda 100% — "Kichiklashtirish" o'chiq (xira).
 */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { topInset } from '@/services/telegramApp';

import { CloseIcon, MinusIcon, PlusIcon } from '@/components/v2/rewards/icons';
import { goBack, productImages, useShopProducts } from '@/components/v2/rewards/parts';
import { R } from '@/constants/v2/routes';
import { fonts } from '@/constants/v2/tokens';
import { DImageViewer } from '@/components/v2/desktop/rewards/DImageViewer';
import { useIsDesktop } from '@/components/v2/desktop/useDesktop';

const ZOOMS = [1, 1.5, 2, 2.5, 3];

export default function V2ImageViewer() {
  return useIsDesktop() ? <DImageViewer /> : <V2ImageViewerMobile />;
}

function V2ImageViewerMobile() {
  const insets = useSafeAreaInsets();
  const { itemId } = useLocalSearchParams<{ itemId: string }>();
  const products = useShopProducts();
  const p = products?.find((x) => x.id === itemId);
  const images = p ? productImages(p) : [];
  const [index, setIndex] = useState(0);
  const [zoomIdx, setZoomIdx] = useState(0);
  const zoom = ZOOMS[zoomIdx];
  const uri = images[index];
  const pageLabel = (i: number) => (i === 0 ? 'muqova' : `${i}-sahifa`);

  return (
    <View style={styles.screen}>
      <View style={[styles.top, { paddingTop: topInset(insets.top) + 10 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Yopish" onPress={() => goBack(R.shopItem(itemId ?? ''))} style={styles.close}>
          <CloseIcon color="#FFFFFF" />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>{p?.name ?? ''}</Text>
        <Text style={styles.count}>{images.length ? `${index + 1} / ${images.length}` : ''}</Text>
      </View>

      <View style={styles.stage}>
        <View style={styles.frame}>
          {uri ? (
            <Image
              source={{ uri }}
              accessibilityLabel={`«${p?.name}» ${pageLabel(index)}, kattalashtirilgan`}
              style={{ width: '100%', height: '100%', transform: [{ scale: zoom }] }}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 34 }]}>
        <View accessibilityRole="toolbar" accessibilityLabel="Masshtab" style={styles.zoom}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kichiklashtirish"
            accessibilityState={{ disabled: zoomIdx === 0 }}
            disabled={zoomIdx === 0}
            onPress={() => setZoomIdx((z) => Math.max(0, z - 1))}
            style={[styles.zoomBtn, zoomIdx === 0 && { opacity: 0.45 }]}
          >
            <MinusIcon />
          </Pressable>
          <Text style={styles.zoomText}>{Math.round(zoom * 100)}%</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kattalashtirish"
            accessibilityState={{ disabled: zoomIdx === ZOOMS.length - 1 }}
            disabled={zoomIdx === ZOOMS.length - 1}
            onPress={() => setZoomIdx((z) => Math.min(ZOOMS.length - 1, z + 1))}
            style={[styles.zoomBtn, zoomIdx === ZOOMS.length - 1 && { opacity: 0.45 }]}
          >
            <PlusIcon />
          </Pressable>
        </View>
        <View accessibilityRole="tablist" accessibilityLabel="Rasmlar" style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {images.map((_, i) => (
            <Pressable
              key={i}
              accessibilityRole="tab"
              accessibilityState={{ selected: i === index }}
              accessibilityLabel={i === 0 ? 'Muqova' : `Ichki sahifa ${i}`}
              onPress={() => setIndex(i)}
              style={styles.tab}
            >
              <View style={[styles.dot, i === index && styles.dotActive]} />
            </Pressable>
          ))}
        </View>
        <Text style={styles.caption}>{p ? `${p.name} · ${pageLabel(index)}` : ''}</Text>
        <Text style={styles.hint}>Ikki barmoq bilan kattalashtiring</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#05080F' },
  top: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, width: '100%', maxWidth: 480, alignSelf: 'center' },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, textAlign: 'center', fontFamily: fonts.display, fontWeight: 'normal', fontSize: 18, color: '#FFFFFF' },
  count: { width: 44, textAlign: 'center', fontFamily: fonts.bodyHeavy, fontWeight: 'normal', fontSize: 14, color: '#C3CAD9' },
  frame: { width: '100%', maxWidth: 480, height: 520, overflow: 'hidden' },
  stage: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  zoom: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 4, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.08)' },
  zoomBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  zoomText: { minWidth: 48, textAlign: 'center', fontFamily: fonts.bodyHeavy, fontWeight: 'normal', fontSize: 13, color: '#FFFFFF' },
  bottom: { paddingTop: 6, paddingHorizontal: 20, alignItems: 'center', gap: 10 },
  tab: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#6B7489' },
  dotActive: { width: 22, backgroundColor: '#FFFFFF' },
  caption: { fontFamily: fonts.bodyHeavy, fontWeight: 'normal', fontSize: 15, color: '#FFFFFF' },
  hint: { fontFamily: fonts.body, fontWeight: 'normal', fontSize: 13, color: '#AEB6C8' },
});
