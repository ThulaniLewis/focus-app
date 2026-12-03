// The pieces of Today v3 (docs/design/v3/TodayV3.dc.html), and Focus's speech bubble, which Spaces
// uses too. Outlined, never filled: a 1px line on the background. Fixed size tiles; long text is cut
// off and the tile opens to full width on tap (no "expand" label). Rose only for the one main button
// and Focus's avatar. Theme values only.
import React from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import type { Line } from '../lib/todayModel';
import { pastelOf } from '../lib/spaceColors';
import type { Space } from '../lib/types';
import { radius, space, type, useColors } from '../theme';
import { Icon } from './Icon';
import { T } from './ui';

/** A list dot in its space's colour (muted for things with no space). */
export function Dot({ spaceId, spaces }: { spaceId?: string; spaces: Space[] }) {
  const c = useColors();
  const sp = spaces.find((s) => s.id === spaceId);
  const ink = sp && sp.privacy === 'everywhere' && sp.kind !== 'private' ? pastelOf(sp, c).ink : c.inkMuted;
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ink }} />;
}

/** A tile's small label row: "Important 3", "Now · Home", "Tomorrow". */
export function TileLabel({ children, icon, count, dotSpace, spaces, avatar }: { children: string; icon?: string; count?: number; dotSpace?: string; spaces?: Space[]; avatar?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {avatar ? <FocusAvatar size={16} /> : null}
      {dotSpace !== undefined && spaces ? <Dot spaceId={dotSpace} spaces={spaces} /> : null}
      {icon ? <Icon name={icon} size={14} color={c.ink} /> : null}
      <T v="caption" color={icon ? c.ink : c.inkMuted} style={{ flex: 1 }} numberOfLines={1}>{children}</T>
      {count != null ? <T v="caption" muted>{String(count)}</T> : null}
    </View>
  );
}

/**
 * A fixed size, outlined tile. Tap opens it to full width with everything in it; tap again closes.
 * `tone` picks the border: important (stronger) or focus (Focus is talking).
 */
export function Tile({
  height,
  open,
  onToggle,
  tone = 'plain',
  label,
  children,
  openBody,
  footer,
  style,
}: {
  height: number;
  open: boolean;
  onToggle: () => void;
  tone?: 'plain' | 'important' | 'focus';
  label: string;
  children: React.ReactNode;
  openBody?: React.ReactNode;
  /** Always shown at the bottom (the Now tile's Start), outside the tap area. */
  footer?: React.ReactNode;
  style?: ViewStyle;
}) {
  const c = useColors();
  const border = open ? c.lineStrong : tone === 'important' ? c.lineStrong : tone === 'focus' ? c.lineFocus : c.line;
  return (
    <View
      style={[
        { borderWidth: 1, borderColor: border, borderRadius: radius.md, padding: 14, overflow: 'hidden', backgroundColor: c.surface },
        open ? { minHeight: height } : { height },
        style,
      ]}
    >
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} style={{ gap: 6, flexShrink: 1 }}>
        {children}
      </Pressable>
      {open && openBody ? <View style={{ gap: 6, marginTop: 6 }}>{openBody}</View> : null}
      {footer ? <View style={{ marginTop: 'auto', paddingTop: space[3] }}>{footer}</View> : null}
    </View>
  );
}

/** Closed tile lines: dot, title cut off, when. */
export function ShortLines({ lines, spaces, max }: { lines: Line[]; spaces: Space[]; max: number }) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      {lines.slice(0, max).map((l) => (
        <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Dot spaceId={l.spaceId} spaces={spaces} />
          <T v="body" style={{ flex: 1, fontSize: 14, lineHeight: 20 }} numberOfLines={1}>{l.title}</T>
          {l.when ? <T v="body" color={c.inkMuted} style={{ fontSize: 14, lineHeight: 20 }} numberOfLines={1}>{l.when}</T> : null}
        </View>
      ))}
    </View>
  );
}

/** Open tile rows: 44 high, a line between, an optional button on the right. */
export function LongLines({ lines, spaces, right }: { lines: Line[]; spaces: Space[]; right?: (l: Line) => React.ReactNode }) {
  const c = useColors();
  return (
    <View>
      {lines.map((l) => (
        <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, borderTopWidth: 1, borderTopColor: c.line }}>
          <Dot spaceId={l.spaceId} spaces={spaces} />
          <T v="body" style={{ flex: 1 }} numberOfLines={1}>{l.title}</T>
          {l.when ? <T v="label" muted>{l.when}</T> : null}
          {right ? right(l) : null}
        </View>
      ))}
    </View>
  );
}

/** A round ▶ for a row: start this one. */
export function PlayButton({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <Icon name="play" size={16} color={c.ink} />
    </Pressable>
  );
}

/** The one main button on a screen: rose, pill shaped, fully visible. */
export function MainButton({ label, icon, onPress }: { label: string; icon?: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ alignSelf: 'flex-start', height: 44, paddingHorizontal: space[5], borderRadius: radius.pill, backgroundColor: c.primary, flexDirection: 'row', alignItems: 'center', gap: space[2], opacity: pressed ? 0.85 : 1 })}
    >
      {icon ? <Icon name={icon} size={16} color={c.onPrimary} /> : null}
      <T v="bodyStrong" color={c.onPrimary}>{label}</T>
    </Pressable>
  );
}

/** An outlined pill: "Something's come up". */
export function OutlinePill({ label, icon, onPress }: { label: string; icon?: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ height: 36, paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1, borderColor: c.lineStrong, flexDirection: 'row', alignItems: 'center', gap: 4, opacity: pressed ? 0.7 : 1 })}
    >
      {icon ? <Icon name={icon} size={14} color={c.ink} /> : null}
      <T v="label" style={{ fontFamily: type.body.fontFamily }}>{label}</T>
    </Pressable>
  );
}

/** A slim one line alert: "● Location is off · Fix". */
export function AlertStrip({ text, action = 'Fix', onPress }: { text: string; action?: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${text} ${action}`} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, flexShrink: 1 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.caution }} />
      <T v="label" color={c.caution} numberOfLines={1} style={{ flexShrink: 1, fontFamily: type.body.fontFamily }}>{`${text.replace(/\.$/, '')} · ${action}`}</T>
    </Pressable>
  );
}

/** Focus's avatar: a small rose circle with the sunset mark. */
export function FocusAvatar({ size = 32 }: { size?: number }) {
  const c = useColors();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="sunrise" size={Math.round(size * 0.6)} color={c.onPrimary} />
    </View>
  );
}

/** Focus talking: avatar plus a speech bubble, one or two sentences, at most two buttons. */
export function FocusBubble({ text, yes, no }: { text: string; yes?: { label: string; onPress: () => void }; no?: { label: string; onPress: () => void } }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <FocusAvatar />
      <View style={{ flex: 1, backgroundColor: c.primarySoft, borderRadius: 18, borderTopLeftRadius: 4, paddingVertical: space[3], paddingHorizontal: 14, gap: 10 }}>
        <T v="body" color={c.primaryStrong} style={{ fontSize: 15, lineHeight: 22 }}>{text}</T>
        {yes || no ? (
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            {yes ? (
              <Pressable onPress={yes.onPress} accessibilityRole="button" style={{ height: 44, paddingHorizontal: space[4], borderRadius: radius.pill, backgroundColor: c.primaryStrong, justifyContent: 'center' }}>
                <T v="body" color={c.primarySoft} style={{ fontSize: 14 }}>{yes.label}</T>
              </Pressable>
            ) : null}
            {no ? (
              <Pressable onPress={no.onPress} accessibilityRole="button" style={{ height: 44, paddingHorizontal: space[4], borderRadius: radius.pill, borderWidth: 1, borderColor: c.primaryStrong, justifyContent: 'center' }}>
                <T v="body" color={c.primaryStrong} style={{ fontSize: 14 }}>{no.label}</T>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
