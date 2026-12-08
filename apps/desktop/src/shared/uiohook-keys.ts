/**
 * Windows virtual-key code → uiohook keycode, as libuiohook computes it
 * (keycode_to_scancode in libuiohook/src/windows/input_helper.c of
 * uiohook-napi 1.5.5, from which this table was generated). The keyboard
 * helper for games run as administrator sends virtual-key codes; converting
 * them the same way keeps its events identical to Share's own hook, so
 * recorded shortcuts match either way.
 */
// prettier-ignore
const VK_TO_UIOHOOK = new Map<number, number>([
  [8, 14], [9, 15], [12, 57420], [13, 28], [16, 42], [17, 29], [18, 56], [19, 3653], [20, 58],
  [21, 112], [25, 121], [27, 1], [32, 57], [33, 3657], [34, 3665], [35, 3663], [36, 3655],
  [37, 57419], [38, 57416], [39, 57421], [40, 57424], [44, 3639], [45, 3666], [46, 3667],
  [48, 11], [49, 2], [50, 3], [51, 4], [52, 5], [53, 6], [54, 7], [55, 8], [56, 9], [57, 10],
  [65, 30], [66, 48], [67, 46], [68, 32], [69, 18], [70, 33], [71, 34], [72, 35], [73, 23],
  [74, 36], [75, 37], [76, 38], [77, 50], [78, 49], [79, 24], [80, 25], [81, 16], [82, 19],
  [83, 31], [84, 20], [85, 22], [86, 47], [87, 17], [88, 45], [89, 21], [90, 44], [91, 3675],
  [92, 3676], [93, 3677], [95, 57439], [96, 82], [97, 79], [98, 80], [99, 81], [100, 75],
  [101, 76], [102, 77], [103, 71], [104, 72], [105, 73], [106, 55], [107, 78], [109, 74],
  [110, 83], [111, 3637], [112, 59], [113, 60], [114, 61], [115, 62], [116, 63], [117, 64],
  [118, 65], [119, 66], [120, 67], [121, 68], [122, 87], [123, 88], [124, 91], [125, 92],
  [126, 93], [127, 99], [128, 100], [129, 101], [130, 102], [131, 103], [132, 104], [133, 105],
  [134, 106], [135, 107], [144, 69], [145, 70], [160, 42], [161, 54], [162, 29], [163, 3613],
  [164, 56], [165, 3640], [166, 57450], [167, 57449], [168, 57447], [169, 57448], [170, 57445],
  [171, 57446], [172, 57394], [173, 57376], [174, 57390], [175, 57392], [176, 57369],
  [177, 57360], [178, 57380], [179, 57378], [181, 57453], [182, 57452], [183, 57377], [186, 39],
  [187, 13], [188, 51], [189, 12], [190, 52], [191, 53], [192, 41], [219, 26], [220, 43],
  [221, 27], [222, 40], [223, 125], [226, 3654], [229, 57444], [230, 57404], [254, 57420],
])

/** Navigation keys whose non-extended form is the numeric keypad's (NumLock off). */
const KEYPAD_NAVIGATION = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e])
const VK_RETURN = 0x0d

/** The uiohook keycode of a low-level hook key event; 0 when uiohook has none. */
export function uiohookCodeFromVk(vk: number, extended: boolean): number {
  const code = VK_TO_UIOHOOK.get(vk) ?? 0
  if (!code) return 0
  if (!extended && KEYPAD_NAVIGATION.has(vk)) return code | 0xee00
  if (extended && vk === VK_RETURN) return code | 0x0e00
  return code
}
