// Common headers and LeetCode's C++ calling convention.
#include <algorithm>
#include <array>
#include <cmath>
#include <climits>
#include <deque>
#include <functional>
#include <iostream>
#include <list>
#include <map>
#include <numeric>
#include <optional>
#include <queue>
#include <set>
#include <stack>
#include <string>
#include <tuple>
#include <type_traits>
#include <unordered_map>
#include <unordered_set>
#include <vector>

using namespace std;
struct ListNode {
    int val;
    ListNode* next;
    ListNode(int x = 0, ListNode* n = nullptr) : val(x), next(n) {}
};
struct TreeNode {
    int val;
    TreeNode *left, *right;
    TreeNode(int x = 0, TreeNode* l = nullptr, TreeNode* r = nullptr) : val(x), left(l), right(r) {}
};

namespace interview {
using Json = picojson::value;
using Array = picojson::array;

template<class T> T decode(const Json& value) {
    if constexpr (is_same_v<T, string> || is_same_v<T, bool>) return value.get<T>();
    else if constexpr (is_same_v<T, char>) return value.get<string>().at(0);
    else if constexpr (is_integral_v<T>) return static_cast<T>(value.get<int64_t>());
    else if constexpr (is_floating_point_v<T>) return static_cast<T>(value.get<double>());
    else if constexpr (is_same_v<T, ListNode*>) {
        ListNode head, *tail = &head;
        for (const auto& item : value.get<Array>()) tail = tail->next = new ListNode(decode<int>(item));
        return head.next;
    } else if constexpr (is_same_v<T, TreeNode*>) {
        const auto& nodes = value.get<Array>();
        if (nodes.empty() || nodes.front().is<picojson::null>()) return nullptr;
        auto root = new TreeNode(decode<int>(nodes.front()));
        queue<TreeNode*> parents;
        parents.push(root);
        size_t index = 1;
        while (!parents.empty() && index < nodes.size()) {
            auto parent = parents.front();
            parents.pop();
            for (auto child : {&parent->left, &parent->right}) {
                if (index == nodes.size()) break;
                const auto& item = nodes[index++];
                if (!item.is<picojson::null>()) {
                    *child = new TreeNode(decode<int>(item));
                    parents.push(*child);
                }
            }
        }
        return root;
    } else {
        T result;
        for (const auto& item : value.get<Array>()) result.push_back(decode<typename T::value_type>(item));
        return result;
    }
}

template<class T> Json encode(const T& value) {
    if constexpr (is_same_v<T, string> || is_same_v<T, bool>) return Json(value);
    else if constexpr (is_same_v<T, char>) return Json(string(1, value));
    else if constexpr (is_integral_v<T>) return Json(static_cast<int64_t>(value));
    else if constexpr (is_floating_point_v<T>) return Json(static_cast<double>(value));
    else if constexpr (is_same_v<T, ListNode*>) {
        Array items;
        for (auto node = value; node; node = node->next) items.push_back(encode(node->val));
        return Json(items);
    } else if constexpr (is_same_v<T, TreeNode*>) {
        Array items;
        queue<TreeNode*> nodes;
        if (value) nodes.push(value);
        while (!nodes.empty()) {
            auto node = nodes.front();
            nodes.pop();
            if (!node) items.push_back(Json());
            else {
                items.push_back(encode(node->val));
                nodes.push(node->left);
                nodes.push(node->right);
            }
        }
        while (!items.empty() && items.back().is<picojson::null>()) items.pop_back();
        return Json(items);
    } else {
        Array items;
        for (const typename T::value_type& item : value) items.push_back(encode(item));
        return Json(items);
    }
}

template<class Solution, class Result, class... Args, size_t... I>
Json call(Solution& obj, Result (Solution::*method)(Args...), const Array& values, index_sequence<I...>) {
    tuple<remove_cvref_t<Args>...> args{decode<remove_cvref_t<Args>>(values.at(I))...};
    auto invoke = [&](auto&... params) -> decltype(auto) { return (obj.*method)(params...); };
    if constexpr (is_void_v<Result>) {
        apply(invoke, args);
        return encode(get<0>(args));
    } else return encode(apply(invoke, args));
}

template<class Solution, class Result, class... Args>
int run(Result (Solution::*method)(Args...)) {
    Json input;
    if (!picojson::parse(input, cin).empty() || !input.is<Array>()) return 1;
    if (input.get<Array>().size() != sizeof...(Args)) return 1;
    Solution solution;
    cout << call(solution, method, input.get<Array>(), index_sequence_for<Args...>{}).serialize() << '\n';
    return 0;
}
} // namespace interview
