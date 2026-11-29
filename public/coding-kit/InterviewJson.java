import java.lang.reflect.*;
import java.math.*;
import java.util.*;

/** Small JSON bridge for ordinary LeetCode Solution methods. No external dependencies. */
public final class InterviewJson {

  private final String text;
  private int pos;

  private InterviewJson(String text) {
    this.text = text;
  }

  public static Object parse(String text) {
    InterviewJson reader = new InterviewJson(text);
    Object value = reader.value();
    reader.space();
    if (reader.pos != text.length()) {
      throw new IllegalArgumentException("Trailing JSON input");
    }
    return value;
  }

  private void space() {
    while (pos < text.length() && Character.isWhitespace(text.charAt(pos))) pos++;
  }

  private char take() {
    return text.charAt(pos++);
  }

  private Object value() {
    space();
    char c = text.charAt(pos);
    if (c == '"') {
      take();
      StringBuilder out = new StringBuilder();
      while ((c = take()) != '"') {
        if (c == '\\') {
          c = take();
          switch (c) {
            case '"':
            case '\\':
            case '/':
              out.append(c);
              break;
            case 'b':
              out.append('\b');
              break;
            case 'f':
              out.append('\f');
              break;
            case 'n':
              out.append('\n');
              break;
            case 'r':
              out.append('\r');
              break;
            case 't':
              out.append('\t');
              break;
            case 'u':
              out.append((char) Integer.parseInt(text.substring(pos, pos + 4), 16));
              pos += 4;
              break;
            default:
              throw new IllegalArgumentException("Invalid JSON escape");
          }
        } else out.append(c);
      }
      return out.toString();
    }
    if (c == '[' || c == '{') {
      take();
      space();
      List<Object> list = new ArrayList<>();
      Map<String, Object> map = new LinkedHashMap<>();
      char end = c == '[' ? ']' : '}';
      if (text.charAt(pos) != end) {
        while (true) {
          Object first = value();
          if (c == '[') {
            list.add(first);
          } else {
            space();
            if (take() != ':') {
              throw new IllegalArgumentException("Expected colon");
            }
            map.put((String) first, value());
          }
          space();
          if (text.charAt(pos) == end) {
            break;
          }
          if (take() != ',') {
            throw new IllegalArgumentException("Expected comma");
          }
        }
      }
      take();
      return c == '[' ? list : map;
    }
    for (String literal : new String[] { "true", "false", "null" }) {
      if (text.startsWith(literal, pos)) {
        pos += literal.length();
        return literal.equals("null") ? null : Boolean.valueOf(literal);
      }
    }
    int start = pos;
    while (pos < text.length() && "-+0123456789.eE".indexOf(text.charAt(pos)) >= 0) pos++;
    return new BigDecimal(text.substring(start, pos));
  }

  public static Object convert(Object value, Type type) {
    if (value == null) {
      return null;
    }
    if (type instanceof ParameterizedType) {
      ParameterizedType generic = (ParameterizedType) type;
      if (generic.getRawType() == List.class) {
        List<Object> result = new ArrayList<>();
        for (Object item : (List<?>) value) {
          result.add(convert(item, generic.getActualTypeArguments()[0]));
        }
        return result;
      }
      throw new IllegalArgumentException("Use a custom driver for " + type);
    }
    Class<?> cls = (Class<?>) type;
    if (cls.isArray()) {
      List<?> list = (List<?>) value;
      Object array = Array.newInstance(cls.getComponentType(), list.size());
      for (int i = 0; i < list.size(); i++) {
        Array.set(array, i, convert(list.get(i), cls.getComponentType()));
      }
      return array;
    }
    if (
      cls == String.class || cls == boolean.class || cls == Boolean.class || cls == Object.class
    ) {
      return value;
    }
    if (cls == char.class || cls == Character.class) {
      return ((String) value).charAt(0);
    }
    Number number = (Number) value;
    if (cls == int.class || cls == Integer.class) {
      return ((BigDecimal) number).intValueExact();
    }
    if (cls == long.class || cls == Long.class) {
      return ((BigDecimal) number).longValueExact();
    }
    if (cls == double.class || cls == Double.class) {
      return number.doubleValue();
    }
    if (cls == float.class || cls == Float.class) {
      return number.floatValue();
    }
    if (cls == short.class || cls == Short.class) {
      return ((BigDecimal) number).shortValueExact();
    }
    if (cls == byte.class || cls == Byte.class) {
      return ((BigDecimal) number).byteValueExact();
    }
    throw new IllegalArgumentException("Use a custom driver for " + type);
  }

  public static String stringify(Object value) {
    if (value == null) {
      return "null";
    }
    if (value instanceof String || value instanceof Character) {
      StringBuilder out = new StringBuilder("\"");
      for (char c : value.toString().toCharArray()) {
        if (c == '"' || c == '\\') {
          out.append('\\').append(c);
        } else if (c < 32) {
          out.append(String.format("\\u%04x", (int) c));
        } else {
          out.append(c);
        }
      }
      return out.append('"').toString();
    }
    if (value instanceof Boolean || value instanceof Number) {
      return value.toString();
    }
    List<String> parts = new ArrayList<>();
    if (value.getClass().isArray()) {
      for (int i = 0; i < Array.getLength(value); i++) {
        parts.add(stringify(Array.get(value, i)));
      }
    } else if (value instanceof Iterable) {
      for (Object item : (Iterable<?>) value) {
        parts.add(stringify(item));
      }
    } else {
      throw new IllegalArgumentException("Use a custom driver for output " + value.getClass());
    }
    return "[" + String.join(",", parts) + "]";
  }

  public static void run(String methodName) throws Exception {
    List<?> inputs = (List<?>) parse(
      new String(System.in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8)
    );
    Method method = null;
    for (Method candidate : Solution.class.getDeclaredMethods()) {
      if (
        candidate.getName().equals(methodName) && candidate.getParameterCount() == inputs.size()
      ) {
        if (method != null) {
          throw new IllegalArgumentException("Use a custom driver for overloaded methods");
        }
        method = candidate;
      }
    }
    if (method == null) {
      throw new IllegalArgumentException("Solution method not found: " + methodName);
    }
    Object[] args = new Object[inputs.size()];
    for (int i = 0; i < args.length; i++) {
      args[i] = convert(inputs.get(i), method.getGenericParameterTypes()[i]);
    }
    method.setAccessible(true);
    Object result;
    try {
      result = method.invoke(new Solution(), args);
    } catch (InvocationTargetException error) {
      throw new RuntimeException(error.getCause());
    }
    System.out.println(
      stringify(method.getReturnType() == void.class && args.length > 0 ? args[0] : result)
    );
  }
}
