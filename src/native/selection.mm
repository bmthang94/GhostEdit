#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <node_api.h>
#include <memory>
#include <unistd.h>
#include <utility>
#include <vector>

template <class T> class Ref {
 public:
  explicit Ref(T value = nullptr) : value_(value) {}
  ~Ref() { if (value_) CFRelease(value_); }
  Ref(const Ref&) = delete;
  Ref& operator=(const Ref&) = delete;
  Ref(Ref&& other) : value_(std::exchange(other.value_, nullptr)) {}
  T get() const { return value_; }

 private:
  T value_;
};

static Ref<CFTypeRef> attribute(AXUIElementRef element, CFStringRef name) {
  CFTypeRef result = nullptr;
  if (element) AXUIElementCopyAttributeValue(element, name, &result);
  return Ref<CFTypeRef>(result);
}

static AXUIElementRef element(const Ref<CFTypeRef>& ref) {
  return ref.get() && CFGetTypeID(ref.get()) == AXUIElementGetTypeID()
    ? static_cast<AXUIElementRef>(ref.get()) : nullptr;
}

static CFStringRef string(const Ref<CFTypeRef>& ref) {
  return ref.get() && CFGetTypeID(ref.get()) == CFStringGetTypeID()
    ? static_cast<CFStringRef>(ref.get()) : nullptr;
}

struct Selection {
  pid_t pid;
  Ref<CFTypeRef> window;
  Ref<CFTypeRef> field;
  Ref<CFTypeRef> text;
  CFRange range;
  NSInteger clipboardChangeCount;
  bool used = false;
};

static Selection* readSelection() {
  NSRunningApplication* front = NSWorkspace.sharedWorkspace.frontmostApplication;
  if (!front || front.processIdentifier == getpid()) return nullptr;
  Ref<AXUIElementRef> app(AXUIElementCreateApplication(front.processIdentifier));
  AXUIElementSetMessagingTimeout(app.get(), 0.5f);
  auto window = attribute(app.get(), kAXFocusedWindowAttribute);
  auto field = attribute(app.get(), kAXFocusedUIElementAttribute);
  auto target = element(field);
  if (!element(window) || !target) return nullptr;
  pid_t targetPid;
  if (AXUIElementGetPid(target, &targetPid) != kAXErrorSuccess ||
      targetPid != front.processIdentifier) return nullptr;

  auto role = attribute(target, kAXRoleAttribute);
  auto subrole = attribute(target, kAXSubroleAttribute);
  if (!string(role) ||
      (!CFEqual(role.get(), kAXTextAreaRole) && !CFEqual(role.get(), kAXTextFieldRole)) ||
      (string(subrole) && CFEqual(subrole.get(), kAXSecureTextFieldSubrole))) {
    return nullptr;
  }

  auto text = attribute(target, kAXSelectedTextAttribute);
  auto rangeValue = attribute(target, kAXSelectedTextRangeAttribute);
  CFRange range;
  if (!string(text) || !rangeValue.get() || CFGetTypeID(rangeValue.get()) != AXValueGetTypeID() ||
      !AXValueGetValue(static_cast<AXValueRef>(rangeValue.get()), static_cast<AXValueType>(kAXValueCFRangeType), &range) ||
      range.location < 0 || range.length <= 0 || range.length > 32000 ||
      CFStringGetLength(string(text)) != range.length ||
      NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier != front.processIdentifier) {
    return nullptr;
  }
  return new Selection{front.processIdentifier, std::move(window), std::move(field),
                       std::move(text), range, NSPasteboard.generalPasteboard.changeCount};
}

static bool textAtRangeEquals(AXUIElementRef field, CFRange range, CFStringRef expected) {
  Ref<AXValueRef> rangeValue(AXValueCreate(static_cast<AXValueType>(kAXValueCFRangeType), &range));
  CFTypeRef text = nullptr;
  if (!rangeValue.get() || AXUIElementCopyParameterizedAttributeValue(
      field, kAXStringForRangeParameterizedAttribute, rangeValue.get(), &text) != kAXErrorSuccess) {
    return false;
  }
  Ref<CFTypeRef> actual(text);
  return string(actual) && CFEqual(text, expected);
}

static napi_value fail(napi_env env, const char* reason) {
  napi_throw_error(env, nullptr, reason);
  return nullptr;
}

static napi_value capture(napi_env env, napi_callback_info) {
  @autoreleasepool {
    if (!AXIsProcessTrusted()) return fail(env, "accessibility-denied");
    auto* selection = readSelection();
    if (!selection) return fail(env, "selection-unavailable");

    napi_value result, token, text, appName;
    napi_create_external(env, selection, [](napi_env, void* data, void*) {
      delete static_cast<Selection*>(data);
    }, nullptr, &token);
    const auto length = selection->range.length;
    std::vector<char16_t> characters(length);
    CFStringGetCharacters(string(selection->text), CFRangeMake(0, length),
                          reinterpret_cast<UniChar*>(characters.data()));
    napi_create_string_utf16(env, characters.data(), characters.size(), &text);
    NSString* name = [NSRunningApplication runningApplicationWithProcessIdentifier:selection->pid].localizedName;
    napi_create_string_utf8(env, name.UTF8String ?: "", NAPI_AUTO_LENGTH, &appName);
    napi_create_object(env, &result);
    napi_set_named_property(env, result, "token", token);
    napi_set_named_property(env, result, "text", text);
    napi_set_named_property(env, result, "appName", appName);
    return result;
  }
}

static napi_value restoreFocus(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    napi_value arg, result;
    size_t argc = 1;
    void* data = nullptr;
    napi_get_cb_info(env, info, &argc, &arg, nullptr, nullptr);
    if (argc != 1 || napi_get_value_external(env, arg, &data) != napi_ok || !data) {
      return fail(env, "invalid-selection");
    }
    const auto* selection = static_cast<Selection*>(data);
    pid_t foreground = NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
    bool activated = foreground == selection->pid;
    if (!activated && foreground == getpid()) {
      NSRunningApplication* target = [NSRunningApplication runningApplicationWithProcessIdentifier:selection->pid];
      activated = [target activateWithOptions:0];
    }
    napi_get_boolean(env, activated, &result);
    return result;
  }
}

static napi_value apply(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    napi_value argv[3], result;
    size_t argc = 3, length = 0;
    bool copy = false;
    void* data = nullptr;
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    if (argc != 3 || napi_get_value_external(env, argv[0], &data) != napi_ok || !data ||
        napi_get_value_string_utf16(env, argv[1], nullptr, 0, &length) != napi_ok ||
        length == 0 || length > 32000 || napi_get_value_bool(env, argv[2], &copy) != napi_ok) {
      return fail(env, "invalid-selection");
    }
    auto* original = static_cast<Selection*>(data);
    if (original->used) return fail(env, "invalid-selection");
    original->used = true;
    if (!AXIsProcessTrusted()) return fail(env, "accessibility-denied");

    std::vector<char16_t> characters(length + 1);
    napi_get_value_string_utf16(env, argv[1], characters.data(), characters.size(), nullptr);
    Ref<CFStringRef> replacement(CFStringCreateWithCharacters(kCFAllocatorDefault,
      reinterpret_cast<const UniChar*>(characters.data()), length));

    std::unique_ptr<Selection> current(readSelection());
    if (!current || current->pid != original->pid ||
        !CFEqual(current->window.get(), original->window.get()) ||
        !CFEqual(current->field.get(), original->field.get()) ||
        !CFEqual(current->text.get(), original->text.get()) ||
        current->range.location != original->range.location ||
        current->range.length != original->range.length) {
      return fail(env, "selection-changed");
    }

    if (copy) {
      NSPasteboard* clipboard = NSPasteboard.generalPasteboard;
      if (clipboard.changeCount != original->clipboardChangeCount) {
        return fail(env, "clipboard-changed");
      }
      NSPasteboardItem* item = [[NSPasteboardItem alloc] init];
      if (![item setString:(__bridge NSString*)replacement.get() forType:NSPasteboardTypeString]) {
        return fail(env, "clipboard-write-failed");
      }
      [clipboard clearContents];
      if (![clipboard writeObjects:@[item]]) return fail(env, "clipboard-write-failed");
    } else {
      auto target = element(current->field);
      Boolean settable = false;
      if (AXUIElementIsAttributeSettable(target, kAXSelectedTextAttribute, &settable) != kAXErrorSuccess ||
          !settable) return fail(env, "selection-read-only");
      if (!textAtRangeEquals(target, current->range, string(current->text))) {
        return fail(env, "selection-read-only");
      }
      auto verified = std::unique_ptr<Selection>(readSelection());
      if (!verified || verified->pid != current->pid ||
          !CFEqual(verified->window.get(), current->window.get()) ||
          !CFEqual(verified->field.get(), current->field.get()) ||
          !CFEqual(verified->text.get(), current->text.get()) ||
          verified->range.location != current->range.location ||
          verified->range.length != current->range.length) {
        return fail(env, "selection-changed");
      }
      if (AXUIElementSetAttributeValue(target, kAXSelectedTextAttribute, replacement.get()) != kAXErrorSuccess ||
          !textAtRangeEquals(target, CFRangeMake(current->range.location, length), replacement.get())) {
        return fail(env, "replacement-failed");
      }
    }
    napi_get_undefined(env, &result);
    return result;
  }
}

static napi_value init(napi_env env, napi_value exports) {
  const napi_property_descriptor methods[] = {
    { "capture", nullptr, capture, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "restoreFocus", nullptr, restoreFocus, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "apply", nullptr, apply, nullptr, nullptr, nullptr, napi_default, nullptr },
  };
  napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
